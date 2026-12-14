import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { LoanStatus } from "@/generated/prisma/enums";
import { createPrismaClient } from "@/lib/prisma";

vi.mock("server-only", () => ({}));

import { sendDueTomorrowReminders } from "@/server/dal/loan-reminders";
import { listNotifications } from "@/server/dal/notifications";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

// US-6 AC2 (#12): "Given a loan due tomorrow, when the daily job runs, then
// the borrower gets a reminder", against the isolated test database. Runs only
// when TEST_DATABASE_URL is set; never point it at Neon or any shared database.
//
// Provisional (pending team confirmation): only PICKED_UP loans are eligible,
// and "tomorrow" is the UTC day after the run.

const RUN = `us6r-${randomUUID().slice(0, 8)}`;
/** The run time; tomorrow is 2031-03-12 (UTC). */
// The reminder job scans every loan in the database, not just this file's, so
// these dates must not be used by any other suite: Vitest runs files in
// parallel, and another suite's picked-up loan due the day after NOW would be
// reminded too (or its community deleted mid-run). Other suites use 2030.
const NOW = new Date("2031-03-11T08:00:00.000Z");

type Ref = { id: string };

function d(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

describe.skipIf(!testDatabaseUrl)("due-tomorrow reminders (test database)", () => {
  const db = testDatabaseUrl ? createPrismaClient(testDatabaseUrl) : null!;
  const getClient = () => db;

  //   lena: MEMBER of Alpha and Beta; owns `drill` in Alpha
  //   bob:  MEMBER of Alpha (borrower)
  //   cara: MEMBER of Alpha
  //   eve:  MEMBER of Beta; owns `ladder` in Beta
  let lena: Ref, bob: Ref, cara: Ref, eve: Ref;
  let alpha: Ref, beta: Ref;
  let drill: Ref, ladder: Ref;

  async function cleanUp() {
    await db.notification.deleteMany({ where: { user: { email: { startsWith: RUN } } } });
    await db.loan.deleteMany({
      where: {
        OR: [{ borrower: { email: { startsWith: RUN } } }, { lender: { email: { startsWith: RUN } } }],
      },
    });
    await db.community.deleteMany({ where: { slug: { startsWith: RUN } } });
    await db.user.deleteMany({ where: { email: { startsWith: RUN } } });
  }

  beforeEach(async () => {
    await cleanUp();
    const user = (name: string) =>
      db.user.create({ data: { email: `${RUN}-${name}@example.test`, name }, select: { id: true } });
    [lena, bob, cara, eve] = await Promise.all([user("Lena"), user("Bob"), user("Cara"), user("Eve")]);
    alpha = await db.community.create({ data: { name: "Alpha", slug: `${RUN}-alpha` }, select: { id: true } });
    beta = await db.community.create({ data: { name: "Beta", slug: `${RUN}-beta` }, select: { id: true } });
    await db.membership.createMany({
      data: [
        { userId: lena.id, communityId: alpha.id, role: "MEMBER" },
        { userId: lena.id, communityId: beta.id, role: "MEMBER" },
        { userId: bob.id, communityId: alpha.id, role: "MEMBER" },
        { userId: cara.id, communityId: alpha.id, role: "MEMBER" },
        { userId: eve.id, communityId: beta.id, role: "MEMBER" },
      ],
    });
    const item = (ownerId: string, communityId: string, title: string) =>
      db.item.create({
        data: { ownerId, communityId, title, description: `${title} for testing`, category: "TOOLS", condition: "GOOD", status: "PUBLISHED" },
        select: { id: true },
      });
    [drill, ladder] = await Promise.all([item(lena.id, alpha.id, "Drill"), item(eve.id, beta.id, "Ladder")]);
  });

  afterAll(async () => {
    if (!testDatabaseUrl) return;
    await cleanUp();
    await db.$disconnect();
  });

  /** A loan of `drill` from lena, ending on `end`. */
  async function loanEnding(end: string, status: LoanStatus = "PICKED_UP", borrower: Ref = bob, lender: Ref = lena, item: Ref = drill) {
    const request = await db.borrowRequest.create({
      data: { itemId: item.id, borrowerId: borrower.id, startDate: d("2031-03-09"), endDate: d(end), status: "APPROVED" },
      select: { id: true },
    });
    return db.loan.create({
      data: {
        requestId: request.id,
        itemId: item.id,
        borrowerId: borrower.id,
        lenderId: lender.id,
        startDate: d("2031-03-09"),
        endDate: d(end),
        status,
      },
      select: { id: true },
    });
  }

  function remindersFor(loan: Ref) {
    return db.notification.findMany({
      where: { loanId: loan.id },
      select: { userId: true, communityId: true, type: true, itemId: true, loanId: true, readAt: true },
    });
  }

  it("stores exactly one unread reminder for the borrower of a picked-up loan due tomorrow", async () => {
    const loan = await loanEnding("2031-03-12");

    expect(await sendDueTomorrowReminders(NOW, getClient)).toBe(1);

    expect(await remindersFor(loan)).toEqual([
      { userId: bob.id, communityId: alpha.id, type: "LOAN_DUE_TOMORROW", itemId: drill.id, loanId: loan.id, readAt: null },
    ]);
  });

  it("notifies only the borrower: not the lender or anyone else", async () => {
    await loanEnding("2031-03-12");

    await sendDueTomorrowReminders(NOW, getClient);

    for (const other of [lena, cara, eve]) {
      expect(await db.notification.count({ where: { userId: other.id } })).toBe(0);
    }
  });

  it.each<[string, string, LoanStatus]>([
    ["a picked-up loan due today", "2031-03-11", "PICKED_UP"],
    ["a picked-up loan due the day after tomorrow", "2031-03-13", "PICKED_UP"],
    ["a picked-up loan already past due", "2031-03-10", "PICKED_UP"],
    ["an approved loan not yet picked up", "2031-03-12", "ACTIVE"],
    ["a returned loan", "2031-03-12", "RETURNED"],
    ["a cancelled loan", "2031-03-12", "CANCELLED"],
  ])("sends nothing for %s", async (_label, end, status) => {
    const loan = await loanEnding(end, status);

    expect(await sendDueTomorrowReminders(NOW, getClient)).toBe(0);

    expect(await remindersFor(loan)).toEqual([]);
  });

  it("reminds borrowers in every community, each in their loan's community", async () => {
    const alphaLoan = await loanEnding("2031-03-12");
    const betaLoan = await loanEnding("2031-03-12", "PICKED_UP", lena, eve, ladder);

    expect(await sendDueTomorrowReminders(NOW, getClient)).toBe(2);

    expect((await remindersFor(alphaLoan)).map((n) => [n.userId, n.communityId])).toEqual([[bob.id, alpha.id]]);
    expect((await remindersFor(betaLoan)).map((n) => [n.userId, n.communityId])).toEqual([[lena.id, beta.id]]);
  });

  it("sends nothing to a borrower who has left the loan's community", async () => {
    const loan = await loanEnding("2031-03-12");
    await db.membership.delete({ where: { userId_communityId: { userId: bob.id, communityId: alpha.id } } });

    expect(await sendDueTomorrowReminders(NOW, getClient)).toBe(0);
    expect(await remindersFor(loan)).toEqual([]);
  });

  it("doesn't remind twice when the job runs again, even later the same day", async () => {
    const loan = await loanEnding("2031-03-12");

    expect(await sendDueTomorrowReminders(NOW, getClient)).toBe(1);
    expect(await sendDueTomorrowReminders(new Date("2031-03-11T20:00:00.000Z"), getClient)).toBe(0);

    expect(await remindersFor(loan)).toHaveLength(1);
  });

  it("doesn't remind twice when two runs race", async () => {
    const loan = await loanEnding("2031-03-12");

    const sent = await Promise.all([sendDueTomorrowReminders(NOW, getClient), sendDueTomorrowReminders(NOW, getClient)]);

    expect(sent[0] + sent[1]).toBe(1);
    expect(await remindersFor(loan)).toHaveLength(1);
  });

  it("rejects a second reminder for the same loan at the database level", async () => {
    const loan = await loanEnding("2031-03-12");
    const row = { userId: bob.id, communityId: alpha.id, type: "LOAN_DUE_TOMORROW" as const, itemId: drill.id, loanId: loan.id };
    await db.notification.create({ data: row });

    await expect(db.notification.create({ data: row })).rejects.toMatchObject({ code: "P2002" });
  });

  it("shows the reminder on the borrower's notifications page, and to nobody else", async () => {
    const loan = await loanEnding("2031-03-12");

    await sendDueTomorrowReminders(NOW, getClient);

    expect(await listNotifications(bob, getClient)).toEqual([
      expect.objectContaining({
        kind: "loan_due_tomorrow",
        read: false,
        community: { id: alpha.id, name: "Alpha" },
        listing: { id: drill.id, title: "Drill" },
        loan: { id: loan.id, endDate: d("2031-03-12") },
      }),
    ]);
    expect(await listNotifications(lena, getClient)).toEqual([]);
  });

  it("removes the reminder with its loan", async () => {
    const loan = await loanEnding("2031-03-12");
    await sendDueTomorrowReminders(NOW, getClient);

    await db.loan.delete({ where: { id: loan.id } });

    expect(await db.notification.count({ where: { userId: bob.id } })).toBe(0);
  });
});
