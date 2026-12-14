import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { LoanStatus } from "@/generated/prisma/enums";
import { createPrismaClient } from "@/lib/prisma";

vi.mock("server-only", () => ({}));

import { listMyLoans } from "@/server/dal/loans";
import { getTrustScores, rateLoan } from "@/server/dal/ratings";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

// US-7 (#20) against the isolated test database. Runs only when
// TEST_DATABASE_URL is set; never point it at Neon or any shared database.
//
// AC1: ratings are allowed only once per loan, only after Returned, and only
//      by the two people on the loan (each rates the other).
// AC2: a trust score is the average of a user's ratings, shown at 3 or more.
//      Decided for #20: per community (only loans whose item is there count).

const RUN = `us7-${randomUUID().slice(0, 8)}`;
const NOW = new Date("2030-07-01T09:30:00.000Z");

type Ref = { id: string };

/** A `@db.Date` value: the given calendar day at UTC midnight. */
function d(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

describe.skipIf(!testDatabaseUrl)("ratings (test database)", () => {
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
  let day = 0;

  async function cleanUp() {
    // Loans restrict deleting their request, item and users, so they go first.
    // Ratings cascade with their loan.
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
    day = 0;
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

  /**
   * A loan in `status` with its approved request, on its own two days so loans
   * never overlap. Defaults: `drill`, lent by lena to bob.
   */
  async function existingLoan(status: LoanStatus, { borrower = bob, lender = lena, item = drill } = {}) {
    day += 3;
    const start = d(`2030-06-${String(day).padStart(2, "0")}`);
    const end = d(`2030-06-${String(day + 1).padStart(2, "0")}`);
    const request = await db.borrowRequest.create({
      data: { itemId: item.id, borrowerId: borrower.id, startDate: start, endDate: end, status: "APPROVED" },
      select: { id: true },
    });
    return db.loan.create({
      data: {
        requestId: request.id,
        itemId: item.id,
        borrowerId: borrower.id,
        lenderId: lender.id,
        startDate: start,
        endDate: end,
        status,
        ...(status === "RETURNED" ? { pickedUpAt: NOW, returnedAt: NOW } : {}),
      },
      select: { id: true },
    });
  }

  /** A stored rating on its own returned loan, for trust-score fixtures. */
  async function storedRating(
    rater: Ref,
    ratee: Ref,
    score: number,
    { item = drill, borrower = rater, lender = ratee } = {},
  ) {
    const loan = await existingLoan("RETURNED", { item, borrower, lender });
    await db.rating.create({ data: { loanId: loan.id, raterId: rater.id, rateeId: ratee.id, score } });
  }

  function ratingsOf(loan: Ref) {
    return db.rating.findMany({
      where: { loanId: loan.id },
      orderBy: { raterId: "asc" },
      select: { raterId: true, rateeId: true, score: true, comment: true },
    });
  }

  function rate(user: Ref, loan: Ref, score: number, communityId: string = alpha.id) {
    return rateLoan(user, { communityId, loanId: loan.id, score }, getClient);
  }

  // ---------- AC1: the two participants rate each other after return ----------

  describe("rateLoan: allowed", () => {
    it("lets the borrower rate the lender after return", async () => {
      const loan = await existingLoan("RETURNED");

      expect(await rate(bob, loan, 5)).toBe("ok");

      expect(await ratingsOf(loan)).toEqual([{ raterId: bob.id, rateeId: lena.id, score: 5, comment: null }]);
    });

    it("lets the lender rate the borrower after return", async () => {
      const loan = await existingLoan("RETURNED");

      expect(await rate(lena, loan, 2)).toBe("ok");

      expect(await ratingsOf(loan)).toEqual([{ raterId: lena.id, rateeId: bob.id, score: 2, comment: null }]);
    });

    it("lets both participants rate the same loan, once each", async () => {
      const loan = await existingLoan("RETURNED");

      expect(await rate(bob, loan, 4)).toBe("ok");
      expect(await rate(lena, loan, 3)).toBe("ok");

      const rows = await ratingsOf(loan);
      expect(rows).toHaveLength(2);
      expect(rows).toEqual(
        expect.arrayContaining([
          { raterId: bob.id, rateeId: lena.id, score: 4, comment: null },
          { raterId: lena.id, rateeId: bob.id, score: 3, comment: null },
        ]),
      );
    });
  });

  // ---------- AC1: once per loan ----------

  describe("rateLoan: once per loan", () => {
    it("refuses a second rating by the same participant and keeps the first", async () => {
      const loan = await existingLoan("RETURNED");
      expect(await rate(bob, loan, 5)).toBe("ok");

      expect(await rate(bob, loan, 1)).toBe("already_rated");

      expect(await ratingsOf(loan)).toEqual([{ raterId: bob.id, rateeId: lena.id, score: 5, comment: null }]);
    });

    it("stores only one of two concurrent ratings by the same participant", async () => {
      const loan = await existingLoan("RETURNED");

      const results = await Promise.all([rate(bob, loan, 5), rate(bob, loan, 1)]);

      expect([...results].sort()).toEqual(["already_rated", "ok"]);
      expect(await ratingsOf(loan)).toHaveLength(1);
    });
  });

  // ---------- AC1: only after Returned ----------

  describe("rateLoan: only after return", () => {
    it.each<LoanStatus>(["ACTIVE", "PICKED_UP", "OVERDUE", "CANCELLED"])(
      "refuses a rating on a %s loan as not_allowed and stores nothing",
      async (status) => {
        const loan = await existingLoan(status);

        expect(await rate(bob, loan, 5)).toBe("not_allowed");
        expect(await rate(lena, loan, 5)).toBe("not_allowed");

        expect(await ratingsOf(loan)).toEqual([]);
      },
    );
  });

  // ---------- AC1: only the two people involved, in this community ----------

  describe("rateLoan: access control", () => {
    it.each<[string, () => { user: Ref; communityId: string }]>([
      ["another member of the community", () => ({ user: cara, communityId: alpha.id })],
      ["a community admin who isn't a participant", () => ({ user: dave, communityId: alpha.id })],
      ["a member of another community", () => ({ user: eve, communityId: beta.id })],
      ["the borrower naming a different community", () => ({ user: lena, communityId: beta.id })],
    ])("returns not_found for %s and stores nothing", async (_label, scenario) => {
      const loan = await existingLoan("RETURNED");
      const { user, communityId } = scenario();

      expect(await rate(user, loan, 5, communityId)).toBe("not_found");

      expect(await ratingsOf(loan)).toEqual([]);
    });

    it("returns not_found for a loan that doesn't exist", async () => {
      expect(await rate(bob, { id: "clx0nosuchloan0001" }, 5)).toBe("not_found");
    });

    it.each<"lender" | "borrower">(["lender", "borrower"])(
      "returns not_found once the %s has left the community",
      async (side) => {
        const loan = await existingLoan("RETURNED");
        const leaver = side === "lender" ? lena : bob;
        await db.membership.delete({ where: { userId_communityId: { userId: leaver.id, communityId: alpha.id } } });

        expect(await rate(leaver, loan, 5)).toBe("not_found");

        expect(await ratingsOf(loan)).toEqual([]);
      },
    );
  });

  // ---------- AC2: trust score ----------

  describe("getTrustScores", () => {
    it("is the average of a user's ratings in this community once they have 3", async () => {
      await storedRating(bob, lena, 4);
      await storedRating(cara, lena, 4);
      await storedRating(dave, lena, 5);

      const scores = await getTrustScores(bob, alpha.id, [lena.id], getClient);

      expect(scores.get(lena.id)).toEqual({ kind: "score", average: 4.3, count: 3 });
    });

    it("counts ratings received as a lender and as a borrower", async () => {
      await storedRating(bob, lena, 5); // lena lent to bob
      await storedRating(cara, lena, 3); // lena lent to cara
      // lena borrows dave's tent in Alpha, and dave rates her as a borrower.
      const daveItem = await db.item.create({
        data: {
          ownerId: dave.id,
          communityId: alpha.id,
          title: "Tent",
          description: "Tent for testing",
          category: "OUTDOOR",
          condition: "GOOD",
          status: "PUBLISHED",
        },
        select: { id: true },
      });
      await storedRating(dave, lena, 1, { item: daveItem, borrower: lena, lender: dave });

      const scores = await getTrustScores(cara, alpha.id, [lena.id], getClient);

      expect(scores.get(lena.id)).toEqual({ kind: "score", average: 3, count: 3 });
    });

    it.each([0, 1, 2])("hides the average with %i rating(s)", async (count) => {
      const raters = [bob, cara, dave].slice(0, count);
      for (const rater of raters) {
        await storedRating(rater, lena, 5);
      }

      const scores = await getTrustScores(bob, alpha.id, [lena.id], getClient);

      expect(scores.get(lena.id)).toEqual({ kind: "not_enough", count });
    });

    it("counts only ratings from loans in this community", async () => {
      await storedRating(bob, lena, 4);
      await storedRating(cara, lena, 4);
      // In Beta: eve lends the ladder to lena and rates her 1.
      await storedRating(eve, lena, 1, { item: ladder, borrower: lena, lender: eve });

      const inAlpha = await getTrustScores(bob, alpha.id, [lena.id], getClient);
      const inBeta = await getTrustScores(eve, beta.id, [lena.id], getClient);

      expect(inAlpha.get(lena.id)).toEqual({ kind: "not_enough", count: 2 });
      expect(inBeta.get(lena.id)).toEqual({ kind: "not_enough", count: 1 });
    });

    it("scores each requested user separately", async () => {
      await storedRating(bob, lena, 5);
      await storedRating(cara, lena, 5);
      await storedRating(dave, lena, 4);
      await storedRating(lena, bob, 2, { borrower: bob, lender: lena });

      const scores = await getTrustScores(cara, alpha.id, [lena.id, bob.id, cara.id], getClient);

      expect(scores.get(lena.id)).toEqual({ kind: "score", average: 4.7, count: 3 });
      expect(scores.get(bob.id)).toEqual({ kind: "not_enough", count: 1 });
      expect(scores.get(cara.id)).toEqual({ kind: "not_enough", count: 0 });
    });

    it("reveals nothing to a viewer who isn't a member of the community", async () => {
      await storedRating(bob, lena, 4);
      await storedRating(cara, lena, 4);
      await storedRating(dave, lena, 5);

      const scores = await getTrustScores(eve, alpha.id, [lena.id], getClient);

      expect(scores.get(lena.id)).toEqual({ kind: "not_enough", count: 0 });
    });
  });

  // ---------- "My loans": the user's own rating ----------

  describe("listMyLoans: myRating", () => {
    it("shows each participant only the score they gave", async () => {
      const loan = await existingLoan("RETURNED");
      expect(await rate(bob, loan, 4)).toBe("ok");

      const [asBorrower] = await listMyLoans(bob, alpha.id, NOW, getClient);
      const [asLender] = await listMyLoans(lena, alpha.id, NOW, getClient);

      expect(asBorrower).toMatchObject({ id: loan.id, myRating: 4, otherPartyId: lena.id });
      expect(asLender).toMatchObject({ id: loan.id, myRating: null, otherPartyId: bob.id });
    });
  });
});
