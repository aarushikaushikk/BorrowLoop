import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { BorrowRequestStatus, LoanStatus } from "@/generated/prisma/enums";
import { fromDbDate, toDbDate, todayUtc } from "@/lib/dates/calendar-date";
import { createPrismaClient } from "@/lib/prisma";

vi.mock("server-only", () => ({}));

import { getItemBookingView } from "@/server/dal/loan-request-views";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

// Runs only when TEST_DATABASE_URL is set, against the confirmed isolated test
// database. Real Prisma queries and @db.Date round-trips; dates are relative
// to today's UTC date so "ended" and "today" are meaningful.

const RUN = `us5v-${randomUUID().slice(0, 8)}`;
const DAY_MS = 24 * 60 * 60 * 1000;

type Ref = { id: string };

/** A calendar date `offset` days from today (UTC). */
function day(offset: number): string {
  return fromDbDate(new Date(toDbDate(todayUtc(new Date())).getTime() + offset * DAY_MS));
}

describe.skipIf(!testDatabaseUrl)("item booking view (test database)", () => {
  const db = testDatabaseUrl ? createPrismaClient(testDatabaseUrl) : null!;
  const getClient = () => db;

  // Fixtures, recreated for every test:
  //   lena: MEMBER of Alpha and Beta; owns `drill` (PUBLISHED) and `draft` (DRAFT) in Alpha
  //   bob, cara: MEMBERs of Alpha (borrowers); nameless: MEMBER of Alpha with no name
  //   dave: ADMIN of Alpha, owns nothing
  //   eve:  MEMBER of Beta only
  let lena: Ref, bob: Ref, cara: Ref, nameless: Ref, dave: Ref, eve: Ref;
  let alpha: Ref, beta: Ref;
  let drill: Ref, draft: Ref;
  let today: string;

  async function cleanUp() {
    // Only rows this file created, in foreign-key order (Loan restricts its
    // request, item, borrower and lender, so loans go first).
    await db.loan.deleteMany({
      where: {
        OR: [
          { item: { community: { slug: { startsWith: RUN } } } },
          { borrower: { email: { startsWith: RUN } } },
          { lender: { email: { startsWith: RUN } } },
        ],
      },
    });
    await db.community.deleteMany({ where: { slug: { startsWith: RUN } } });
    await db.user.deleteMany({ where: { email: { startsWith: RUN } } });
  }

  beforeEach(async () => {
    await cleanUp();
    today = day(0);
    const user = (name: string, displayName: string | null = name) =>
      db.user.create({ data: { email: `${RUN}-${name}@example.test`, name: displayName }, select: { id: true } });
    [lena, bob, cara, nameless, dave, eve] = await Promise.all([
      user("lena"),
      user("bob"),
      user("cara"),
      user("nameless", null),
      user("dave"),
      user("eve"),
    ]);
    alpha = await db.community.create({ data: { name: "Alpha", slug: `${RUN}-alpha` }, select: { id: true } });
    beta = await db.community.create({ data: { name: "Beta", slug: `${RUN}-beta` }, select: { id: true } });
    await db.membership.createMany({
      data: [
        { userId: lena.id, communityId: alpha.id, role: "MEMBER" },
        { userId: lena.id, communityId: beta.id, role: "MEMBER" },
        { userId: bob.id, communityId: alpha.id, role: "MEMBER" },
        { userId: cara.id, communityId: alpha.id, role: "MEMBER" },
        { userId: nameless.id, communityId: alpha.id, role: "MEMBER" },
        { userId: dave.id, communityId: alpha.id, role: "ADMIN" },
        { userId: eve.id, communityId: beta.id, role: "MEMBER" },
      ],
    });
    const item = (title: string, status: "PUBLISHED" | "DRAFT") =>
      db.item.create({
        data: { ownerId: lena.id, communityId: alpha.id, title, description: `${title} for testing`, category: "TOOLS", condition: "GOOD", status },
        select: { id: true },
      });
    [drill, draft] = await Promise.all([item("Drill", "PUBLISHED"), item("Draft saw", "DRAFT")]);
  });

  afterAll(async () => {
    if (!testDatabaseUrl) return;
    await cleanUp();
    await db.$disconnect();
  });

  function request(borrower: Ref, start: number, end: number, status: BorrowRequestStatus = "PENDING") {
    return db.borrowRequest.create({
      data: { itemId: drill.id, borrowerId: borrower.id, startDate: toDbDate(day(start)), endDate: toDbDate(day(end)), status },
      select: { id: true },
    });
  }

  async function loan(status: LoanStatus, borrower: Ref, start: number, end: number) {
    const approved = await request(borrower, start, end, "APPROVED");
    await db.loan.create({
      data: {
        requestId: approved.id,
        itemId: drill.id,
        borrowerId: borrower.id,
        lenderId: lena.id,
        startDate: toDbDate(day(start)),
        endDate: toDbDate(day(end)),
        status,
      },
    });
    return approved;
  }

  function view(user: Ref, communityId = alpha.id, itemId = drill.id) {
    return getItemBookingView(user, { communityId, itemId }, today, getClient);
  }

  describe("visibility", () => {
    it.each([
      ["a non-member of the item's community", () => ({ user: eve, communityId: alpha.id, itemId: drill.id })],
      ["the owner naming another community the item isn't in", () => ({ user: lena, communityId: beta.id, itemId: drill.id })],
      ["a DRAFT item", () => ({ user: bob, communityId: alpha.id, itemId: draft.id })],
      ["a nonexistent item", () => ({ user: bob, communityId: alpha.id, itemId: `${RUN}-missing` })],
    ])("returns null for %s", async (_label, scenario) => {
      const { user, communityId, itemId } = scenario();
      expect(await view(user, communityId, itemId)).toBeNull();
    });
  });

  describe("reserved dates", () => {
    it("lists ACTIVE and OVERDUE loans that haven't ended, including one ending today, sorted by start date", async () => {
      await loan("ACTIVE", bob, 5, 7);
      await loan("OVERDUE", cara, -3, 0);
      await loan("RETURNED", bob, 10, 12);
      await loan("CANCELLED", cara, 14, 15);
      await loan("ACTIVE", bob, -10, -5);

      const result = await view(cara);

      expect(result?.reserved).toEqual([
        { startDate: day(-3), endDate: day(0) },
        { startDate: day(5), endDate: day(7) },
      ]);
    });

    it("shows the owner the same reserved dates, as dates only with no borrower identity", async () => {
      await loan("ACTIVE", bob, 5, 7);

      const result = await view(lena);

      expect(result?.reserved).toEqual([{ startDate: day(5), endDate: day(7) }]);
      expect(Object.keys(result?.reserved[0] ?? {}).sort()).toEqual(["endDate", "startDate"]);
      expect(JSON.stringify(result?.reserved)).not.toContain(bob.id);
    });

    it("doesn't reserve dates for PENDING or DECLINED requests", async () => {
      await request(bob, 3, 4, "PENDING");
      await request(cara, 3, 4, "DECLINED");

      expect((await view(dave))?.reserved).toEqual([]);
    });
  });

  describe("a borrower's view", () => {
    it("lists only the viewer's own requests that haven't ended, with their statuses", async () => {
      const pending = await request(bob, 3, 4, "PENDING");
      const declined = await request(bob, 8, 9, "DECLINED");
      const approved = await loan("ACTIVE", bob, 12, 13);
      await request(bob, -6, -4, "DECLINED");
      await request(cara, 3, 4, "PENDING");

      const result = await view(bob);

      expect(result?.myRequests).toEqual([
        { id: pending.id, startDate: day(3), endDate: day(4), status: "PENDING" },
        { id: declined.id, startDate: day(8), endDate: day(9), status: "DECLINED" },
        { id: approved.id, startDate: day(12), endDate: day(13), status: "APPROVED" },
      ]);
    });

    it("never includes other borrowers' requests, names, IDs or emails, nor the owner's pending list", async () => {
      await request(cara, 3, 4, "PENDING");
      await request(nameless, 5, 6, "PENDING");

      const result = await view(bob);

      expect(result?.myRequests).toEqual([]);
      expect(result?.pendingRequests).toEqual([]);
      const json = JSON.stringify(result);
      for (const leaked of [cara.id, nameless.id, lena.id, "cara", "@example.test"]) {
        expect(json).not.toContain(leaked);
      }
    });

    it("gives a community admin who doesn't own the item no pending list", async () => {
      await request(bob, 3, 4, "PENDING");

      const result = await view(dave);

      expect(result).toEqual({ reserved: [], pendingRequests: [], myRequests: [] });
    });
  });

  describe("the owner's view", () => {
    it("lists PENDING requests that haven't ended with the borrower's name only, sorted by start date", async () => {
      const fromCara = await request(cara, 6, 8, "PENDING");
      const fromBob = await request(bob, 3, 4, "PENDING");
      await request(bob, 10, 11, "DECLINED");
      await request(cara, -5, -2, "PENDING");
      await loan("ACTIVE", bob, 20, 21);

      const result = await view(lena);

      expect(result?.pendingRequests).toEqual([
        { id: fromBob.id, startDate: day(3), endDate: day(4), borrowerName: "bob" },
        { id: fromCara.id, startDate: day(6), endDate: day(8), borrowerName: "cara" },
      ]);
      expect(result?.myRequests).toEqual([]);
    });

    it("never exposes borrowers' IDs or emails, and gives a null name when the borrower has none", async () => {
      const request1 = await request(nameless, 3, 4, "PENDING");

      const result = await view(lena);

      expect(result?.pendingRequests).toEqual([{ id: request1.id, startDate: day(3), endDate: day(4), borrowerName: null }]);
      const json = JSON.stringify(result);
      expect(json).not.toContain(nameless.id);
      expect(json).not.toContain("@example.test");
    });
  });
});
