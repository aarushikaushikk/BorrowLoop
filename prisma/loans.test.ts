import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { LoanStatus } from "@/generated/prisma/enums";
import { createPrismaClient } from "@/lib/prisma";

vi.mock("server-only", () => ({}));

import { getItemBookingView } from "@/server/dal/loan-request-views";
import { approveLoanRequest, createLoanRequest } from "@/server/dal/loan-requests";
import {
  cancelLoanRequest,
  listMyLoans,
  listMyPendingRequests,
  transitionLoan,
  type LoanTransitionAction,
} from "@/server/dal/loans";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

// US-6 (#12) AC1 and AC3 against the isolated test database. Runs only when
// TEST_DATABASE_URL is set; never point it at Neon or any shared database.
//
// Provisional rules (PRD US-6 "Who" column, pending team confirmation): the
// lender confirms pickup and return; only the borrower cancels, and only an
// approved loan. Overdue is computed: PICKED_UP and today (UTC) after endDate.

const RUN = `us6-${randomUUID().slice(0, 8)}`;
const NOW = new Date("2030-06-11T09:30:00.000Z");

type Ref = { id: string };

/** A `@db.Date` value: the given calendar day at UTC midnight. */
function d(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

describe.skipIf(!testDatabaseUrl)("loans after approval (test database)", () => {
  const db = testDatabaseUrl ? createPrismaClient(testDatabaseUrl) : null!;
  const getClient = () => db;

  // Fixtures, recreated for every test:
  //   lena: MEMBER of Alpha and Beta; owns `drill` (PUBLISHED) in Alpha
  //   bob:  MEMBER of Alpha (borrower)
  //   cara: MEMBER of Alpha (another member)
  //   dave: ADMIN of Alpha, owns nothing
  //   eve:  MEMBER of Beta only; owns `ladder` (PUBLISHED) in Beta
  let lena: Ref, bob: Ref, cara: Ref, dave: Ref, eve: Ref;
  let alpha: Ref, beta: Ref;
  let drill: Ref, ladder: Ref;

  async function cleanUp() {
    // Loans restrict deleting their request, item and users, so they go first.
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
    const user = (name: string) =>
      db.user.create({ data: { email: `${RUN}-${name}@example.test`, name }, select: { id: true } });
    [lena, bob, cara, dave, eve] = await Promise.all([
      user("Lena"),
      user("Bob"),
      user("Cara"),
      user("Dave"),
      user("Eve"),
    ]);
    alpha = await db.community.create({ data: { name: "Alpha", slug: `${RUN}-alpha` }, select: { id: true } });
    beta = await db.community.create({ data: { name: "Beta", slug: `${RUN}-beta` }, select: { id: true } });
    await db.membership.createMany({
      data: [
        { userId: lena.id, communityId: alpha.id, role: "MEMBER" },
        { userId: lena.id, communityId: beta.id, role: "MEMBER" },
        { userId: bob.id, communityId: alpha.id, role: "MEMBER" },
        { userId: cara.id, communityId: alpha.id, role: "MEMBER" },
        { userId: dave.id, communityId: alpha.id, role: "ADMIN" },
        { userId: eve.id, communityId: beta.id, role: "MEMBER" },
      ],
    });
    const item = (ownerId: string, communityId: string, title: string) =>
      db.item.create({
        data: {
          ownerId,
          communityId,
          title,
          description: `${title} for testing`,
          category: "TOOLS",
          condition: "GOOD",
          status: "PUBLISHED",
        },
        select: { id: true },
      });
    [drill, ladder] = await Promise.all([item(lena.id, alpha.id, "Drill"), item(eve.id, beta.id, "Ladder")]);
  });

  afterAll(async () => {
    if (!testDatabaseUrl) return;
    await cleanUp();
    await db.$disconnect();
  });

  // ---------- Fixture helpers ----------

  /** A loan in `status` with its approved request. Defaults: `drill`, lent by lena to bob. */
  async function existingLoan(
    status: LoanStatus,
    { borrower = bob, lender = lena, item = drill, start = "2030-06-10", end = "2030-06-12" } = {},
  ) {
    const request = await db.borrowRequest.create({
      data: { itemId: item.id, borrowerId: borrower.id, startDate: d(start), endDate: d(end), status: "APPROVED" },
      select: { id: true },
    });
    return db.loan.create({
      data: {
        requestId: request.id,
        itemId: item.id,
        borrowerId: borrower.id,
        lenderId: lender.id,
        startDate: d(start),
        endDate: d(end),
        status,
      },
      select: { id: true, requestId: true },
    });
  }

  function loanRow(id: string) {
    return db.loan.findUniqueOrThrow({
      where: { id },
      select: { status: true, pickedUpAt: true, returnedAt: true, updatedAt: true },
    });
  }

  function act(user: Ref, loan: Ref, action: LoanTransitionAction, communityId: string = alpha.id) {
    return transitionLoan(user, { communityId, loanId: loan.id, action }, NOW, getClient);
  }

  // ---------- AC1: allowed transitions ----------

  describe("transitionLoan: allowed transitions", () => {
    it("lets the lender confirm pickup of an approved loan, recording when", async () => {
      const loan = await existingLoan("ACTIVE");

      expect(await act(lena, loan, "confirmPickup")).toBe("ok");

      expect(await loanRow(loan.id)).toMatchObject({ status: "PICKED_UP", pickedUpAt: NOW, returnedAt: null });
    });

    it("lets the lender confirm return of a picked-up loan, recording when", async () => {
      const loan = await existingLoan("PICKED_UP");

      expect(await act(lena, loan, "confirmReturn")).toBe("ok");

      expect(await loanRow(loan.id)).toMatchObject({ status: "RETURNED", returnedAt: NOW });
    });

    it("lets the borrower cancel an approved loan", async () => {
      const loan = await existingLoan("ACTIVE");

      expect(await act(bob, loan, "cancel")).toBe("ok");

      expect(await loanRow(loan.id)).toMatchObject({ status: "CANCELLED", pickedUpAt: null, returnedAt: null });
    });

    it("runs the whole lifecycle: approved → picked up → returned", async () => {
      const loan = await existingLoan("ACTIVE");

      expect(await act(lena, loan, "confirmPickup")).toBe("ok");
      expect(await act(lena, loan, "confirmReturn")).toBe("ok");

      expect((await loanRow(loan.id)).status).toBe("RETURNED");
    });

    it("treats a legacy stored OVERDUE loan as picked up, so its return can be confirmed", async () => {
      const loan = await existingLoan("OVERDUE");

      expect(await act(lena, loan, "confirmReturn")).toBe("ok");

      expect((await loanRow(loan.id)).status).toBe("RETURNED");
    });
  });

  // ---------- AC1: everything else is refused, and nothing changes ----------

  describe("transitionLoan: refused by the lifecycle", () => {
    it.each<[string, LoanStatus, "lena" | "bob", LoanTransitionAction]>([
      ["the borrower confirming pickup", "ACTIVE", "bob", "confirmPickup"],
      ["the borrower confirming return", "PICKED_UP", "bob", "confirmReturn"],
      ["the lender cancelling an approved loan (provisional)", "ACTIVE", "lena", "cancel"],
      ["the borrower cancelling after pickup", "PICKED_UP", "bob", "cancel"],
      ["confirming return before pickup", "ACTIVE", "lena", "confirmReturn"],
      ["confirming pickup twice", "PICKED_UP", "lena", "confirmPickup"],
      ["any action on a returned loan", "RETURNED", "lena", "confirmReturn"],
      ["picking up a cancelled loan", "CANCELLED", "lena", "confirmPickup"],
      ["cancelling a cancelled loan", "CANCELLED", "bob", "cancel"],
    ])("refuses %s as not_allowed and leaves the loan unchanged", async (_label, status, who, action) => {
      const loan = await existingLoan(status);
      const before = await loanRow(loan.id);

      expect(await act(who === "lena" ? lena : bob, loan, action)).toBe("not_allowed");

      expect(await loanRow(loan.id)).toEqual(before);
    });

    it("lets only one of two racing pickups succeed", async () => {
      const loan = await existingLoan("ACTIVE");

      const results = await Promise.all([act(lena, loan, "confirmPickup"), act(lena, loan, "confirmPickup")]);

      expect([...results].sort()).toEqual(["not_allowed", "ok"]);
      expect((await loanRow(loan.id)).status).toBe("PICKED_UP");
    });
  });

  // ---------- Access control: participants of a loan in this community only ----------

  describe("transitionLoan: access control", () => {
    it.each<[string, () => { user: Ref; communityId: string }]>([
      ["another member of the community", () => ({ user: cara, communityId: alpha.id })],
      ["a community admin who isn't a participant", () => ({ user: dave, communityId: alpha.id })],
      ["a member of another community", () => ({ user: eve, communityId: beta.id })],
      ["the lender naming a different community", () => ({ user: lena, communityId: beta.id })],
    ])("returns not_found for %s and changes nothing", async (_label, scenario) => {
      const loan = await existingLoan("ACTIVE");
      const before = await loanRow(loan.id);
      const { user, communityId } = scenario();

      for (const action of ["confirmPickup", "confirmReturn", "cancel"] as const) {
        expect(await act(user, loan, action, communityId)).toBe("not_found");
      }
      expect(await loanRow(loan.id)).toEqual(before);
    });

    it("returns not_found for a loan that doesn't exist", async () => {
      expect(await act(lena, { id: "clx0nosuchloan0001" }, "confirmPickup")).toBe("not_found");
    });

    it.each<["lender" | "borrower", LoanTransitionAction]>([
      ["lender", "confirmPickup"],
      ["borrower", "cancel"],
    ])("returns not_found once the %s has left the community", async (side, action) => {
      const loan = await existingLoan("ACTIVE");
      const leaver = side === "lender" ? lena : bob;
      await db.membership.delete({ where: { userId_communityId: { userId: leaver.id, communityId: alpha.id } } });

      expect(await act(leaver, loan, action)).toBe("not_found");
      expect((await loanRow(loan.id)).status).toBe("ACTIVE");
    });
  });

  // ---------- AC1: picked-up loans keep their dates reserved ----------

  describe("availability", () => {
    it("refuses a new request overlapping a picked-up loan", async () => {
      await existingLoan("PICKED_UP");

      expect(
        await createLoanRequest(
          cara,
          { communityId: alpha.id, itemId: drill.id, range: { startDate: d("2030-06-12"), endDate: d("2030-06-14") } },
          getClient,
        ),
      ).toBe("unavailable");
    });

    it("refuses approving a pending request that overlaps a picked-up loan", async () => {
      const pending = await db.borrowRequest.create({
        data: { itemId: drill.id, borrowerId: cara.id, startDate: d("2030-06-11"), endDate: d("2030-06-11") },
        select: { id: true },
      });
      await existingLoan("PICKED_UP");

      expect(await approveLoanRequest(lena, { communityId: alpha.id, requestId: pending.id }, getClient)).toBe(
        "unavailable",
      );
    });

    it("shows a picked-up loan's dates as reserved on the item page", async () => {
      await existingLoan("PICKED_UP");

      const view = await getItemBookingView(cara, { communityId: alpha.id, itemId: drill.id }, "2030-06-01", getClient);

      expect(view?.reserved).toEqual([{ startDate: "2030-06-10", endDate: "2030-06-12" }]);
    });

    it.each<[string, "lena" | "bob", LoanTransitionAction, LoanStatus]>([
      ["cancelled by the borrower", "bob", "cancel", "ACTIVE"],
      ["returned", "lena", "confirmReturn", "PICKED_UP"],
    ])("frees the dates once the loan is %s", async (_label, who, action, status) => {
      const loan = await existingLoan(status);
      expect(await act(who === "bob" ? bob : lena, loan, action)).toBe("ok");

      expect(
        await createLoanRequest(
          cara,
          { communityId: alpha.id, itemId: drill.id, range: { startDate: d("2030-06-10"), endDate: d("2030-06-12") } },
          getClient,
        ),
      ).toEqual({ id: expect.any(String) });
    });
  });

  // ---------- "My loans" (AC1 controls, AC3 overdue for both sides) ----------

  describe("listMyLoans", () => {
    it("shows the lender and the borrower the same loan from their own side, without emails", async () => {
      const loan = await existingLoan("ACTIVE");

      const shared = {
        id: loan.id,
        // US-9 (#22): the loan's request keys its chat thread.
        requestId: loan.requestId,
        state: "APPROVED",
        item: { id: drill.id, title: "Drill" },
        startDate: d("2030-06-10"),
        endDate: d("2030-06-12"),
        overdue: false,
        // US-7 (#20): neither side has rated this (unreturned) loan.
        myRating: null,
      };
      expect(await listMyLoans(lena, alpha.id, NOW, getClient)).toEqual([
        { ...shared, role: "lender", otherPartyName: "Bob", otherPartyId: bob.id },
      ]);
      expect(await listMyLoans(bob, alpha.id, NOW, getClient)).toEqual([
        { ...shared, role: "borrower", otherPartyName: "Lena", otherPartyId: lena.id },
      ]);
    });

    it("shows nothing to members who aren't participants", async () => {
      await existingLoan("ACTIVE");

      expect(await listMyLoans(cara, alpha.id, NOW, getClient)).toEqual([]);
      expect(await listMyLoans(dave, alpha.id, NOW, getClient)).toEqual([]);
    });

    it("shows only loans in the given community", async () => {
      await existingLoan("ACTIVE");
      await existingLoan("ACTIVE", { borrower: lena, lender: eve, item: ladder });

      expect((await listMyLoans(lena, alpha.id, NOW, getClient)).map((l) => l.item.title)).toEqual(["Drill"]);
      expect((await listMyLoans(lena, beta.id, NOW, getClient)).map((l) => l.item.title)).toEqual(["Ladder"]);
      expect(await listMyLoans(eve, alpha.id, NOW, getClient)).toEqual([]);
    });

    it("shows nothing once the user has left the community", async () => {
      await existingLoan("ACTIVE");
      await db.membership.delete({ where: { userId_communityId: { userId: bob.id, communityId: alpha.id } } });

      expect(await listMyLoans(bob, alpha.id, NOW, getClient)).toEqual([]);
    });

    it("maps every stored status to its lifecycle state, newest start date first", async () => {
      await existingLoan("ACTIVE", { start: "2030-06-01", end: "2030-06-02" });
      await existingLoan("PICKED_UP", { start: "2030-06-03", end: "2030-06-04" });
      await existingLoan("RETURNED", { start: "2030-06-05", end: "2030-06-06" });
      await existingLoan("CANCELLED", { start: "2030-06-07", end: "2030-06-08" });
      await existingLoan("OVERDUE", { start: "2030-06-20", end: "2030-06-21" });

      expect((await listMyLoans(lena, alpha.id, NOW, getClient)).map((l) => l.state)).toEqual([
        "PICKED_UP",
        "CANCELLED",
        "RETURNED",
        "PICKED_UP",
        "APPROVED",
      ]);
    });

    it.each<[string, LoanStatus, string, boolean]>([
      ["a picked-up loan past its end date", "PICKED_UP", "2030-06-10", true],
      ["a picked-up loan due today", "PICKED_UP", "2030-06-11", false],
      ["an approved loan past its end date", "ACTIVE", "2030-06-10", false],
      ["a returned loan past its end date", "RETURNED", "2030-06-10", false],
      ["a legacy OVERDUE loan past its end date", "OVERDUE", "2030-06-10", true],
    ])("computes overdue for %s, the same for both participants", async (_label, status, end, overdue) => {
      await existingLoan(status, { start: "2030-06-09", end });

      expect((await listMyLoans(lena, alpha.id, NOW, getClient))[0]?.overdue).toBe(overdue);
      expect((await listMyLoans(bob, alpha.id, NOW, getClient))[0]?.overdue).toBe(overdue);
    });
  });

  // ---------- AC1: the borrower cancels a pending request (Requested → Cancelled) ----------

  describe("cancelLoanRequest", () => {
    function pendingRequest(borrower: Ref = bob, start = "2030-06-10", end = "2030-06-12", item: Ref = drill) {
      return db.borrowRequest.create({
        data: { itemId: item.id, borrowerId: borrower.id, startDate: d(start), endDate: d(end) },
        select: { id: true },
      });
    }

    async function requestRow(id: string) {
      return db.borrowRequest.findUniqueOrThrow({ where: { id }, select: { status: true, updatedAt: true } });
    }

    function cancel(user: Ref, request: Ref, communityId: string = alpha.id) {
      return cancelLoanRequest(user, { communityId, requestId: request.id }, getClient);
    }

    it("lets the borrower cancel their own pending request, creating no loan", async () => {
      const request = await pendingRequest();

      expect(await cancel(bob, request)).toBe("ok");

      expect((await requestRow(request.id)).status).toBe("CANCELLED");
      expect(await db.loan.count({ where: { requestId: request.id } })).toBe(0);
    });

    it("leaves the request unchanged when the lender tries to cancel it (not_allowed)", async () => {
      const request = await pendingRequest();
      const before = await requestRow(request.id);

      expect(await cancel(lena, request)).toBe("not_allowed");

      expect(await requestRow(request.id)).toEqual(before);
    });

    it.each<[string, "APPROVED" | "DECLINED" | "CANCELLED"]>([
      ["an approved request (cancel the loan instead)", "APPROVED"],
      ["a declined request", "DECLINED"],
      ["an already cancelled request", "CANCELLED"],
    ])("refuses to cancel %s as not_allowed", async (_label, status) => {
      const request = await db.borrowRequest.create({
        data: { itemId: drill.id, borrowerId: bob.id, startDate: d("2030-06-10"), endDate: d("2030-06-12"), status },
        select: { id: true },
      });
      const before = await requestRow(request.id);

      expect(await cancel(bob, request)).toBe("not_allowed");

      expect(await requestRow(request.id)).toEqual(before);
    });

    it.each<[string, () => { user: Ref; communityId: string }]>([
      ["another member of the community", () => ({ user: cara, communityId: alpha.id })],
      ["a community admin", () => ({ user: dave, communityId: alpha.id })],
      ["a member of another community", () => ({ user: eve, communityId: beta.id })],
      ["the borrower naming a different community", () => ({ user: bob, communityId: beta.id })],
    ])("returns not_found for %s and changes nothing", async (_label, scenario) => {
      const request = await pendingRequest();
      const before = await requestRow(request.id);
      const { user, communityId } = scenario();

      expect(await cancel(user, request, communityId)).toBe("not_found");

      expect(await requestRow(request.id)).toEqual(before);
    });

    it("returns not_found once the borrower has left the community", async () => {
      const request = await pendingRequest();
      await db.membership.delete({ where: { userId_communityId: { userId: bob.id, communityId: alpha.id } } });

      expect(await cancel(bob, request)).toBe("not_found");
      expect((await requestRow(request.id)).status).toBe("PENDING");
    });

    it("can't be approved after it was cancelled", async () => {
      const request = await pendingRequest();
      await cancel(bob, request);

      expect(await approveLoanRequest(lena, { communityId: alpha.id, requestId: request.id }, getClient)).toBe(
        "not_found",
      );
      expect(await db.loan.count({ where: { requestId: request.id } })).toBe(0);
    });

    it("lets exactly one of a racing cancel and approve win", async () => {
      const request = await pendingRequest();

      const [cancelled, approved] = await Promise.all([
        cancel(bob, request),
        approveLoanRequest(lena, { communityId: alpha.id, requestId: request.id }, getClient),
      ]);

      const status = (await requestRow(request.id)).status;
      const loans = await db.loan.count({ where: { requestId: request.id } });
      if (cancelled === "ok") {
        expect(approved).toBe("not_found");
        expect([status, loans]).toEqual(["CANCELLED", 0]);
      } else {
        expect([cancelled, approved]).toEqual(["not_allowed", "approved"]);
        expect([status, loans]).toEqual(["APPROVED", 1]);
      }
    });
  });

  describe("listMyPendingRequests", () => {
    it("shows the borrower their own pending requests in this community, soonest first", async () => {
      const later = await db.borrowRequest.create({
        data: { itemId: drill.id, borrowerId: bob.id, startDate: d("2030-07-01"), endDate: d("2030-07-02") },
        select: { id: true },
      });
      const sooner = await db.borrowRequest.create({
        data: { itemId: drill.id, borrowerId: bob.id, startDate: d("2030-06-10"), endDate: d("2030-06-12") },
        select: { id: true },
      });

      expect(await listMyPendingRequests(bob, alpha.id, getClient)).toEqual([
        { id: sooner.id, item: { id: drill.id, title: "Drill" }, startDate: d("2030-06-10"), endDate: d("2030-06-12") },
        { id: later.id, item: { id: drill.id, title: "Drill" }, startDate: d("2030-07-01"), endDate: d("2030-07-02") },
      ]);
    });

    it("leaves out requests that aren't pending, other people's, and other communities'", async () => {
      for (const status of ["APPROVED", "DECLINED", "CANCELLED"] as const) {
        await db.borrowRequest.create({
          data: { itemId: drill.id, borrowerId: bob.id, startDate: d("2030-06-10"), endDate: d("2030-06-12"), status },
        });
      }
      await db.borrowRequest.create({
        data: { itemId: drill.id, borrowerId: cara.id, startDate: d("2030-06-10"), endDate: d("2030-06-12") },
      });
      await db.borrowRequest.create({
        data: { itemId: ladder.id, borrowerId: lena.id, startDate: d("2030-06-10"), endDate: d("2030-06-12") },
      });

      expect(await listMyPendingRequests(bob, alpha.id, getClient)).toEqual([]);
      expect(await listMyPendingRequests(lena, alpha.id, getClient)).toEqual([]);
      expect(await listMyPendingRequests(lena, beta.id, getClient)).toHaveLength(1);
    });

    it("shows nothing once the borrower has left the community", async () => {
      await db.borrowRequest.create({
        data: { itemId: drill.id, borrowerId: bob.id, startDate: d("2030-06-10"), endDate: d("2030-06-12") },
      });
      await db.membership.delete({ where: { userId_communityId: { userId: bob.id, communityId: alpha.id } } });

      expect(await listMyPendingRequests(bob, alpha.id, getClient)).toEqual([]);
    });
  });
});
