import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { LoanStatus } from "@/generated/prisma/enums";
import { createPrismaClient } from "@/lib/prisma";

vi.mock("server-only", () => ({}));

import { addBlockedRange, type AvailabilityDb } from "@/server/dal/availability";
import { approveLoanRequest, createLoanRequest, declineLoanRequest } from "@/server/dal/loan-requests";
import type { DayRange } from "@/server/domain/booking";
import { listNotifications } from "@/server/dal/notifications";
import {
  prismaLoanRequestNotifier,
  type LoanRequestDeclinedEvent,
  type LoanRequestNotifier,
} from "@/server/notifications/loan-request-notifier";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

// Runs only when TEST_DATABASE_URL is set, against the confirmed isolated test
// database. Never point it at Neon or any shared database. Everything here is
// real: the Prisma queries, the parameterized lock statements, row locks under
// READ COMMITTED, and @db.Date round-trips.

const RUN = `us5-${randomUUID().slice(0, 8)}`;
/** Per-test limit for the lock-contention tests (Vitest's default is 5 s). */
const CONCURRENCY_TIMEOUT = 30_000;
/** How long a competitor may take to reach the holder's lock before the test fails. */
const SYNC_DEADLINE_MS = 5_000;

type Ref = { id: string };
type Tx = Prisma.TransactionClient;

/** A `@db.Date` value: the given calendar day at UTC midnight. */
function d(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

function range(start: string, end: string): DayRange {
  return { startDate: d(start), endDate: d(end) };
}

const pidRowsSchema = z.array(z.object({ pid: z.number() }));
/** One backend in the holder's lock-wait chain. No query text, user or address is selected. */
const chainRowsSchema = z.array(
  z.object({
    pid: z.number(),
    competitor: z.boolean(),
    wait_event_type: z.string().nullable(),
    wait_event: z.string().nullable(),
    blockers: z.array(z.number()),
  }),
);
/**
 * The application_name of the connections the competing DAL calls run on.
 * Only these backends count toward the expected number of waiters, so an
 * unrelated transaction in the database can never satisfy the count.
 */
const COMPETITOR_APPLICATION_NAME = `${RUN}-competitor`;

describe.skipIf(!testDatabaseUrl)("loan requests (test database)", () => {
  const db = testDatabaseUrl ? createPrismaClient(testDatabaseUrl) : null!;
  /** A separate client, so holder transactions always use their own connection. */
  const holderDb = testDatabaseUrl ? createPrismaClient(testDatabaseUrl) : null!;
  /**
   * The client the concurrency tests' competing DAL calls use. Its
   * connections carry COMPETITOR_APPLICATION_NAME (a pg pool option; the
   * connection string itself is passed through untouched).
   */
  const competitorDb = testDatabaseUrl
    ? new PrismaClient({
        adapter: new PrismaPg({ connectionString: testDatabaseUrl, application_name: COMPETITOR_APPLICATION_NAME }),
      })
    : null!;
  const getClient = () => db;
  const competitorClient = () => competitorDb;

  // Fixtures, recreated for every test:
  //   lena: MEMBER of Alpha and Beta; owns `drill` (PUBLISHED) and `draft` (DRAFT) in Alpha
  //   bob:  MEMBER of Alpha (borrower)
  //   cara: MEMBER of Alpha (second borrower)
  //   dave: ADMIN of Alpha, owns nothing
  //   eve:  MEMBER of Beta only; owns `ladder` (PUBLISHED) in Beta
  let lena: Ref, bob: Ref, cara: Ref, dave: Ref, eve: Ref;
  let alpha: Ref, beta: Ref;
  let drill: Ref, draft: Ref, ladder: Ref;

  async function cleanUp() {
    // Only rows this file created, in foreign-key order. Loan restricts
    // deleting its request, item, borrower and lender, so loans go first.
    // Deleting the communities then cascades to memberships, items, borrow
    // requests and availability; deleting the users cascades to anything left.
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
      user("lena"),
      user("bob"),
      user("cara"),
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
        { userId: dave.id, communityId: alpha.id, role: "ADMIN" },
        { userId: eve.id, communityId: beta.id, role: "MEMBER" },
      ],
    });
    const item = (ownerId: string, communityId: string, title: string, status: "PUBLISHED" | "DRAFT") =>
      db.item.create({
        data: { ownerId, communityId, title, description: `${title} for testing`, category: "TOOLS", condition: "GOOD", status },
        select: { id: true },
      });
    [drill, draft, ladder] = await Promise.all([
      item(lena.id, alpha.id, "Drill", "PUBLISHED"),
      item(lena.id, alpha.id, "Draft saw", "DRAFT"),
      item(eve.id, beta.id, "Ladder", "PUBLISHED"),
    ]);
  });

  afterAll(async () => {
    if (!testDatabaseUrl) return;
    await cleanUp();
    await Promise.all([db.$disconnect(), holderDb.$disconnect(), competitorDb.$disconnect()]);
  });

  // ---------- Fixture helpers ----------

  function pendingRequest(borrower: Ref, start: string, end: string, item: Ref = drill) {
    return db.borrowRequest.create({
      data: { itemId: item.id, borrowerId: borrower.id, startDate: d(start), endDate: d(end) },
      select: { id: true },
    });
  }

  /** An existing loan on `drill` (lent by lena) in the given status, with its approved request. */
  async function existingLoan(status: LoanStatus, borrower: Ref, start: string, end: string) {
    const request = await db.borrowRequest.create({
      data: { itemId: drill.id, borrowerId: borrower.id, startDate: d(start), endDate: d(end), status: "APPROVED" },
      select: { id: true },
    });
    return db.loan.create({
      data: {
        requestId: request.id,
        itemId: drill.id,
        borrowerId: borrower.id,
        lenderId: lena.id,
        startDate: d(start),
        endDate: d(end),
        status,
      },
      select: { id: true },
    });
  }

  function blockedRange(start: string, end: string) {
    return db.availability.create({ data: { itemId: drill.id, startDate: d(start), endDate: d(end) } });
  }

  async function requestStatus(id: string) {
    return (await db.borrowRequest.findUniqueOrThrow({ where: { id }, select: { status: true } })).status;
  }

  function loansForRequest(requestId: string) {
    return db.loan.findMany({ where: { requestId } });
  }

  function requestCountFor(borrower: Ref) {
    return db.borrowRequest.count({ where: { borrowerId: borrower.id } });
  }

  function recordingNotifier() {
    const calls: LoanRequestDeclinedEvent[] = [];
    const notifier: LoanRequestNotifier = {
      async requestDeclined(_tx, event) {
        calls.push(event);
      },
    };
    return { notifier, calls };
  }

  // ---------- Deterministic lock synchronization ----------

  /**
   * Polls until at least `expected` competitor backends are waiting in the
   * holder's lock-wait chain. Fails fast if every competitor has already
   * finished, which means it never waited on the holder, and fails after
   * SYNC_DEADLINE_MS otherwise. The short sleep is only the polling interval:
   * the test proceeds on the observed lock wait, never on a delay.
   *
   * The chain is followed transitively. `pg_blocking_pids` reports only a
   * backend's direct blockers, and when two transactions queue for the same
   * locked row, the second waits on the first waiter's tuple lock rather than
   * on the holder. Counting direct waiters only would never see it (the
   * cycle 2 GREEN sync failure). Only backends whose application_name is
   * COMPETITOR_APPLICATION_NAME are counted.
   */
  async function waitUntilBlockedBy(holderPid: number, expected: number, settled: () => number, total: number) {
    const deadline = Date.now() + SYNC_DEADLINE_MS;
    for (;;) {
      const chain = chainRowsSchema.parse(
        await db.$queryRaw(Prisma.sql`
          WITH RECURSIVE chain(pid) AS (
            SELECT a.pid FROM pg_stat_activity a
            WHERE ${holderPid}::int = ANY(pg_blocking_pids(a.pid))
            UNION
            SELECT a.pid FROM pg_stat_activity a
            JOIN chain c ON c.pid = ANY(pg_blocking_pids(a.pid))
          )
          SELECT a.pid,
                 (a.application_name = ${COMPETITOR_APPLICATION_NAME}) AS competitor,
                 a.wait_event_type,
                 a.wait_event,
                 pg_blocking_pids(a.pid) AS blockers
          FROM chain c
          JOIN pg_stat_activity a ON a.pid = c.pid
          ORDER BY a.pid
        `),
      );
      const n = chain.filter((row) => row.competitor).length;
      if (n >= expected) return;
      if (settled() === total) {
        throw new Error(`Competitors finished without waiting on the holder's locks (waiting: ${n}, expected: ${expected}).`);
      }
      if (Date.now() > deadline) {
        const detail =
          chain
            .map(
              (row) =>
                `pid ${row.pid}${row.competitor ? " (competitor)" : ""} waiting on ${row.wait_event_type ?? "?"}/${row.wait_event ?? "?"}, blocked by [${row.blockers.join(", ")}]`,
            )
            .join("; ") || "no backends";
        throw new Error(
          `Timed out: ${n} competitor transaction(s) in holder ${holderPid}'s lock-wait chain, expected ${expected}. Chain: ${detail}.`,
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }

  /**
   * Runs `hold` in its own transaction and keeps it open, starts every
   * competitor, waits until all of them are blocked on the holder's locks,
   * then commits the holder and returns the competitors' results in order.
   */
  async function raceAgainstHolder<T>(hold: (tx: Tx) => Promise<void>, competitors: Array<() => Promise<T>>): Promise<T[]> {
    let release!: () => void;
    const released = new Promise<void>((resolve) => (release = resolve));
    let reportPid!: (pid: number) => void;
    const pidReady = new Promise<number>((resolve) => (reportPid = resolve));

    const holder = holderDb.$transaction(
      async (tx) => {
        const [{ pid }] = pidRowsSchema.parse(await tx.$queryRaw(Prisma.sql`SELECT pg_backend_pid() AS pid`));
        await hold(tx);
        reportPid(pid);
        await released;
      },
      { maxWait: 10_000, timeout: CONCURRENCY_TIMEOUT },
    );
    // Never rejects, so a holder failure is reported instead of left unhandled.
    const holderOutcome = holder.then(
      () => null,
      (error: unknown) => error,
    );
    const first = await Promise.race([pidReady, holderOutcome.then((error) => ({ error }))]);
    if (typeof first !== "number") {
      throw first.error ?? new Error("The holder transaction finished before taking its locks.");
    }

    let settledCount = 0;
    const running = competitors.map((start) =>
      start().finally(() => {
        settledCount += 1;
      }),
    );
    const all = Promise.all(running);
    all.catch(() => {}); // awaited below; avoids an unhandled rejection while syncing

    try {
      await waitUntilBlockedBy(first, competitors.length, () => settledCount, competitors.length);
    } finally {
      release();
      const holderError = await holderOutcome;
      if (holderError) throw holderError;
    }
    return all;
  }

  /**
   * A client for a DAL function that opens its own interactive transaction,
   * which instead runs its callback inside the holder's transaction `tx`. The
   * DAL code (lock statements and writes) is unchanged; only the transaction
   * boundary moves, so its locks stay held until the holder commits. The
   * array form of $transaction isn't used by the DAL and is rejected.
   */
  function insideHolder(tx: Tx): AvailabilityDb {
    const $transaction = ((callback: unknown) => {
      if (typeof callback !== "function") {
        throw new Error("insideHolder only supports interactive (callback) transactions.");
      }
      return (callback as (inner: Tx) => Promise<unknown>)(tx);
    }) as AvailabilityDb["$transaction"];
    return { item: tx.item, availability: tx.availability, $transaction };
  }

  /** Holds the item row exclusively, as an approval in progress does. */
  const lockItemForUpdate = (itemId: string) => async (tx: Tx) => {
    await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Item" WHERE "id" = ${itemId} FOR UPDATE`);
  };

  // ---------- createLoanRequest ----------

  describe("createLoanRequest", () => {
    it("creates a PENDING request for the session user on free dates", async () => {
      const result = await createLoanRequest(
        bob,
        { communityId: alpha.id, itemId: drill.id, range: range("2030-06-10", "2030-06-12") },
        getClient,
      );

      expect(result).toEqual({ id: expect.any(String) });
      const id = typeof result === "object" ? result.id : "";
      const row = await db.borrowRequest.findUniqueOrThrow({ where: { id } });
      expect(row).toMatchObject({
        itemId: drill.id,
        borrowerId: bob.id,
        status: "PENDING",
        startDate: d("2030-06-10"),
        endDate: d("2030-06-12"),
      });
      expect(await db.loan.count({ where: { itemId: drill.id } })).toBe(0);
    });

    it.each<[string, LoanStatus]>([
      ["an ACTIVE loan", "ACTIVE"],
      ["an OVERDUE loan", "OVERDUE"],
    ])("rejects dates overlapping %s and writes nothing (AC1)", async (_label, status) => {
      await existingLoan(status, cara, "2030-06-10", "2030-06-12");

      const result = await createLoanRequest(
        bob,
        { communityId: alpha.id, itemId: drill.id, range: range("2030-06-11", "2030-06-14") },
        getClient,
      );

      expect(result).toBe("unavailable");
      expect(await requestCountFor(bob)).toBe(0);
    });

    it("rejects a request sharing only a boundary day with an approved loan (AC1)", async () => {
      await existingLoan("ACTIVE", cara, "2030-06-10", "2030-06-12");

      const result = await createLoanRequest(
        bob,
        { communityId: alpha.id, itemId: drill.id, range: range("2030-06-12", "2030-06-15") },
        getClient,
      );

      expect(result).toBe("unavailable");
      expect(await requestCountFor(bob)).toBe(0);
    });

    it("rejects dates overlapping a lender-blocked range", async () => {
      await blockedRange("2030-06-10", "2030-06-12");

      const result = await createLoanRequest(
        bob,
        { communityId: alpha.id, itemId: drill.id, range: range("2030-06-12", "2030-06-13") },
        getClient,
      );

      expect(result).toBe("unavailable");
      expect(await requestCountFor(bob)).toBe(0);
    });

    it.each<[string, LoanStatus]>([
      ["a RETURNED loan", "RETURNED"],
      ["a CANCELLED loan", "CANCELLED"],
    ])("allows dates overlapping %s", async (_label, status) => {
      await existingLoan(status, cara, "2030-06-10", "2030-06-12");

      const result = await createLoanRequest(
        bob,
        { communityId: alpha.id, itemId: drill.id, range: range("2030-06-11", "2030-06-12") },
        getClient,
      );

      expect(result).toEqual({ id: expect.any(String) });
    });

    it("allows dates adjacent to an approved loan and a blocked range", async () => {
      await existingLoan("ACTIVE", cara, "2030-06-10", "2030-06-12");
      await blockedRange("2030-06-16", "2030-06-18");

      const result = await createLoanRequest(
        bob,
        { communityId: alpha.id, itemId: drill.id, range: range("2030-06-13", "2030-06-15") },
        getClient,
      );

      expect(result).toEqual({ id: expect.any(String) });
    });

    it("allows overlapping PENDING and DECLINED requests, which reserve nothing", async () => {
      await pendingRequest(cara, "2030-06-10", "2030-06-12");
      await db.borrowRequest.create({
        data: { itemId: drill.id, borrowerId: dave.id, startDate: d("2030-06-10"), endDate: d("2030-06-12"), status: "DECLINED" },
      });

      const result = await createLoanRequest(
        bob,
        { communityId: alpha.id, itemId: drill.id, range: range("2030-06-10", "2030-06-12") },
        getClient,
      );

      expect(result).toEqual({ id: expect.any(String) });
    });

    it("rejects a request for the requester's own item and writes nothing (AC4)", async () => {
      const result = await createLoanRequest(
        lena,
        { communityId: alpha.id, itemId: drill.id, range: range("2030-06-10", "2030-06-12") },
        getClient,
      );

      expect(result).toBe("own_item");
      expect(await requestCountFor(lena)).toBe(0);
    });

    it("treats an own-item request as own_item even when the dates are taken (AC4)", async () => {
      await existingLoan("ACTIVE", cara, "2030-06-10", "2030-06-12");

      const result = await createLoanRequest(
        lena,
        { communityId: alpha.id, itemId: drill.id, range: range("2030-06-10", "2030-06-12") },
        getClient,
      );

      expect(result).toBe("own_item");
    });

    it.each([
      ["a non-member of the item's community", () => ({ user: eve, communityId: alpha.id, itemId: drill.id })],
      ["a member naming another community the item isn't in", () => ({ user: eve, communityId: beta.id, itemId: drill.id })],
      ["a member requesting an item from a community they don't belong to", () => ({ user: bob, communityId: beta.id, itemId: ladder.id })],
      ["a DRAFT item", () => ({ user: bob, communityId: alpha.id, itemId: draft.id })],
      ["a nonexistent item", () => ({ user: bob, communityId: alpha.id, itemId: `${RUN}-missing` })],
    ])("returns not_found for %s and writes nothing", async (_label, scenario) => {
      const { user, communityId, itemId } = scenario();

      const result = await createLoanRequest(user, { communityId, itemId, range: range("2030-06-10", "2030-06-12") }, getClient);

      expect(result).toBe("not_found");
      expect(await requestCountFor(user)).toBe(0);
    });

    it("rejects an inverted range with a RangeError and writes nothing, even on an item with no bookings", async () => {
      await expect(
        createLoanRequest(bob, { communityId: alpha.id, itemId: drill.id, range: range("2030-06-12", "2030-06-10") }, getClient),
      ).rejects.toThrow(RangeError);
      expect(await requestCountFor(bob)).toBe(0);
    });
  });

  // ---------- approveLoanRequest ----------

  describe("approveLoanRequest", () => {
    it("approves a pending request and creates its loan from the stored request (AC2)", async () => {
      const request = await pendingRequest(bob, "2030-06-10", "2030-06-12");

      const result = await approveLoanRequest(lena, { communityId: alpha.id, requestId: request.id }, getClient);

      expect(result).toBe("approved");
      expect(await requestStatus(request.id)).toBe("APPROVED");
      const loans = await loansForRequest(request.id);
      expect(loans).toHaveLength(1);
      expect(loans[0]).toMatchObject({
        itemId: drill.id,
        borrowerId: bob.id,
        lenderId: lena.id,
        startDate: d("2030-06-10"),
        endDate: d("2030-06-12"),
        status: "ACTIVE",
      });
    });

    it("makes the approved dates unavailable to everyone else (AC2)", async () => {
      const request = await pendingRequest(bob, "2030-06-10", "2030-06-12");
      expect(await approveLoanRequest(lena, { communityId: alpha.id, requestId: request.id }, getClient)).toBe("approved");

      for (const other of [cara, dave]) {
        const result = await createLoanRequest(
          other,
          { communityId: alpha.id, itemId: drill.id, range: range("2030-06-12", "2030-06-13") },
          getClient,
        );
        expect(result).toBe("unavailable");
        expect(await requestCountFor(other)).toBe(0);
      }
    });

    it("leaves an overlapping pending request PENDING, and approving it afterwards is unavailable", async () => {
      const first = await pendingRequest(bob, "2030-06-10", "2030-06-12");
      const second = await pendingRequest(cara, "2030-06-11", "2030-06-13");

      expect(await approveLoanRequest(lena, { communityId: alpha.id, requestId: first.id }, getClient)).toBe("approved");
      expect(await requestStatus(second.id)).toBe("PENDING");

      expect(await approveLoanRequest(lena, { communityId: alpha.id, requestId: second.id }, getClient)).toBe("unavailable");
      expect(await requestStatus(second.id)).toBe("PENDING");
      expect(await loansForRequest(second.id)).toHaveLength(0);
    });

    it.each([
      ["a blocked range added after the request", () => blockedRange("2030-06-12", "2030-06-12")],
      ["an OVERDUE loan", () => existingLoan("OVERDUE", cara, "2030-06-08", "2030-06-10")],
    ])("rechecks availability and rejects approval over %s", async (_label, addConflict) => {
      const request = await pendingRequest(bob, "2030-06-10", "2030-06-12");
      await addConflict();

      const result = await approveLoanRequest(lena, { communityId: alpha.id, requestId: request.id }, getClient);

      expect(result).toBe("unavailable");
      expect(await requestStatus(request.id)).toBe("PENDING");
      expect(await loansForRequest(request.id)).toHaveLength(0);
    });

    it.each([
      ["the borrower themselves", () => ({ user: bob, communityId: alpha.id })],
      ["another member of the community", () => ({ user: cara, communityId: alpha.id })],
      ["a community admin who doesn't own the item", () => ({ user: dave, communityId: alpha.id })],
      ["a member of another community", () => ({ user: eve, communityId: alpha.id })],
      ["the owner naming a different community", () => ({ user: lena, communityId: beta.id })],
    ])("returns not_found for %s and changes nothing", async (_label, scenario) => {
      const request = await pendingRequest(bob, "2030-06-10", "2030-06-12");
      const { user, communityId } = scenario();

      const result = await approveLoanRequest(user, { communityId, requestId: request.id }, getClient);

      expect(result).toBe("not_found");
      expect(await requestStatus(request.id)).toBe("PENDING");
      expect(await loansForRequest(request.id)).toHaveLength(0);
    });

    it.each(["DECLINED", "CANCELLED"] as const)("returns not_found for a %s request", async (status) => {
      const request = await db.borrowRequest.create({
        data: { itemId: drill.id, borrowerId: bob.id, startDate: d("2030-06-10"), endDate: d("2030-06-12"), status },
        select: { id: true },
      });

      expect(await approveLoanRequest(lena, { communityId: alpha.id, requestId: request.id }, getClient)).toBe("not_found");
      expect(await requestStatus(request.id)).toBe(status);
      expect(await loansForRequest(request.id)).toHaveLength(0);
    });

    it("returns not_found when the same request is approved a second time, keeping one loan", async () => {
      const request = await pendingRequest(bob, "2030-06-10", "2030-06-12");

      expect(await approveLoanRequest(lena, { communityId: alpha.id, requestId: request.id }, getClient)).toBe("approved");
      expect(await approveLoanRequest(lena, { communityId: alpha.id, requestId: request.id }, getClient)).toBe("not_found");
      expect(await loansForRequest(request.id)).toHaveLength(1);
    });

    it("returns not_found once the item is no longer PUBLISHED", async () => {
      const request = await pendingRequest(bob, "2030-06-10", "2030-06-12");
      await db.item.update({ where: { id: drill.id }, data: { status: "ARCHIVED" } });

      expect(await approveLoanRequest(lena, { communityId: alpha.id, requestId: request.id }, getClient)).toBe("not_found");
      expect(await loansForRequest(request.id)).toHaveLength(0);
    });

    it.each([
      ["the borrower", () => bob],
      ["the lender", () => lena],
    ])("returns not_found when %s has left the community", async (_label, leaver) => {
      const request = await pendingRequest(bob, "2030-06-10", "2030-06-12");
      await db.membership.delete({ where: { userId_communityId: { userId: leaver().id, communityId: alpha.id } } });

      expect(await approveLoanRequest(lena, { communityId: alpha.id, requestId: request.id }, getClient)).toBe("not_found");
      expect(await requestStatus(request.id)).toBe("PENDING");
      expect(await loansForRequest(request.id)).toHaveLength(0);
    });
  });

  // ---------- declineLoanRequest ----------

  describe("declineLoanRequest", () => {
    it("declines a pending request, creates no loan and keeps the dates open (AC3)", async () => {
      const request = await pendingRequest(bob, "2030-06-10", "2030-06-12");
      const { notifier } = recordingNotifier();

      const result = await declineLoanRequest(lena, { communityId: alpha.id, requestId: request.id }, notifier, getClient);

      expect(result).toBe("declined");
      expect(await requestStatus(request.id)).toBe("DECLINED");
      expect(await loansForRequest(request.id)).toHaveLength(0);

      // The same dates can still be requested and approved.
      const again = await createLoanRequest(
        cara,
        { communityId: alpha.id, itemId: drill.id, range: range("2030-06-10", "2030-06-12") },
        getClient,
      );
      expect(again).toEqual({ id: expect.any(String) });
      const againId = typeof again === "object" ? again.id : "";
      expect(await approveLoanRequest(lena, { communityId: alpha.id, requestId: againId }, getClient)).toBe("approved");
    });

    it("notifies the borrower exactly once, with IDs read from the database only (AC3 port)", async () => {
      const request = await pendingRequest(bob, "2030-06-10", "2030-06-12");
      const { notifier, calls } = recordingNotifier();

      await declineLoanRequest(lena, { communityId: alpha.id, requestId: request.id }, notifier, getClient);

      expect(calls).toEqual([{ recipientId: bob.id, communityId: alpha.id, requestId: request.id, itemId: drill.id }]);
      // Exactly these keys: no email, name, location or message text.
      expect(Object.keys(calls[0] ?? {}).sort()).toEqual(["communityId", "itemId", "recipientId", "requestId"]);
    });

    it("calls the notifier inside the decline transaction, before the decline is visible to others", async () => {
      const request = await pendingRequest(bob, "2030-06-10", "2030-06-12");
      const seen: Array<{ insideTransaction: string; outside: string }> = [];
      const notifier: LoanRequestNotifier = {
        async requestDeclined(tx, event) {
          const inside = await tx.borrowRequest.findUniqueOrThrow({ where: { id: event.requestId }, select: { status: true } });
          const outside = await holderDb.borrowRequest.findUniqueOrThrow({
            where: { id: event.requestId },
            select: { status: true },
          });
          seen.push({ insideTransaction: inside.status, outside: outside.status });
        },
      };

      expect(await declineLoanRequest(lena, { communityId: alpha.id, requestId: request.id }, notifier, getClient)).toBe(
        "declined",
      );
      expect(seen).toEqual([{ insideTransaction: "DECLINED", outside: "PENDING" }]);
    });

    it("rolls the decline back when the notifier fails", async () => {
      const request = await pendingRequest(bob, "2030-06-10", "2030-06-12");
      const failing: LoanRequestNotifier = {
        async requestDeclined() {
          throw new Error("notification store unavailable");
        },
      };

      await expect(
        declineLoanRequest(lena, { communityId: alpha.id, requestId: request.id }, failing, getClient),
      ).rejects.toThrow("notification store unavailable");
      expect(await requestStatus(request.id)).toBe("PENDING");
    });

    it.each([
      ["the borrower themselves", () => ({ user: bob, communityId: alpha.id })],
      ["another member of the community", () => ({ user: cara, communityId: alpha.id })],
      ["a community admin who doesn't own the item", () => ({ user: dave, communityId: alpha.id })],
      ["a member of another community", () => ({ user: eve, communityId: alpha.id })],
      ["the owner naming a different community", () => ({ user: lena, communityId: beta.id })],
    ])("returns not_found for %s, changes nothing and notifies no one", async (_label, scenario) => {
      const request = await pendingRequest(bob, "2030-06-10", "2030-06-12");
      const { notifier, calls } = recordingNotifier();
      const { user, communityId } = scenario();

      const result = await declineLoanRequest(user, { communityId, requestId: request.id }, notifier, getClient);

      expect(result).toBe("not_found");
      expect(await requestStatus(request.id)).toBe("PENDING");
      expect(calls).toEqual([]);
    });

    it("returns not_found for a request that isn't pending and notifies no one", async () => {
      const request = await pendingRequest(bob, "2030-06-10", "2030-06-12");
      expect(await approveLoanRequest(lena, { communityId: alpha.id, requestId: request.id }, getClient)).toBe("approved");
      const { notifier, calls } = recordingNotifier();

      expect(await declineLoanRequest(lena, { communityId: alpha.id, requestId: request.id }, notifier, getClient)).toBe(
        "not_found",
      );
      expect(await requestStatus(request.id)).toBe("APPROVED");
      expect(await loansForRequest(request.id)).toHaveLength(1);
      expect(calls).toEqual([]);
    });

    it("returns not_found when the lender has left the community", async () => {
      const request = await pendingRequest(bob, "2030-06-10", "2030-06-12");
      await db.membership.delete({ where: { userId_communityId: { userId: lena.id, communityId: alpha.id } } });
      const { notifier, calls } = recordingNotifier();

      expect(await declineLoanRequest(lena, { communityId: alpha.id, requestId: request.id }, notifier, getClient)).toBe(
        "not_found",
      );
      expect(await requestStatus(request.id)).toBe("PENDING");
      expect(calls).toEqual([]);
    });
  });

  // ---------- AC3: borrower notified through the real in-app notifier ----------

  describe("declineLoanRequest with the in-app notifier (AC3)", () => {
    const notifier = prismaLoanRequestNotifier;

    function declineNotifications(requestId: string) {
      return db.notification.findMany({
        where: { borrowRequestId: requestId },
        select: { userId: true, communityId: true, type: true, itemId: true, borrowRequestId: true, readAt: true },
      });
    }

    function notificationCountFor(user: Ref) {
      return db.notification.count({ where: { userId: user.id } });
    }

    it("stores exactly one unread LOAN_REQUEST_DECLINED notification for the borrower", async () => {
      const request = await pendingRequest(bob, "2030-06-10", "2030-06-12");

      expect(await declineLoanRequest(lena, { communityId: alpha.id, requestId: request.id }, notifier, getClient)).toBe(
        "declined",
      );

      expect(await declineNotifications(request.id)).toEqual([
        {
          userId: bob.id,
          communityId: alpha.id,
          type: "LOAN_REQUEST_DECLINED",
          itemId: drill.id,
          borrowRequestId: request.id,
          readAt: null,
        },
      ]);
    });

    it("notifies only the borrower: not the lender, other members, the admin or other communities", async () => {
      const request = await pendingRequest(bob, "2030-06-10", "2030-06-12");

      await declineLoanRequest(lena, { communityId: alpha.id, requestId: request.id }, notifier, getClient);

      expect(await notificationCountFor(bob)).toBe(1);
      for (const other of [lena, cara, dave, eve]) {
        expect(await notificationCountFor(other)).toBe(0);
      }
    });

    it("shows the decline on the borrower's notifications page with the item and dates, and to nobody else", async () => {
      const request = await pendingRequest(bob, "2030-06-10", "2030-06-12");

      await declineLoanRequest(lena, { communityId: alpha.id, requestId: request.id }, notifier, getClient);

      expect(await listNotifications(bob, getClient)).toEqual([
        expect.objectContaining({
          kind: "loan_request_declined",
          read: false,
          community: { id: alpha.id, name: "Alpha" },
          listing: { id: drill.id, title: "Drill" },
          request: { id: request.id, startDate: d("2030-06-10"), endDate: d("2030-06-12") },
        }),
      ]);
      expect(await listNotifications(lena, getClient)).toEqual([]);
      expect(await listNotifications(cara, getClient)).toEqual([]);
    });

    it("hides the notification once the borrower has left the community", async () => {
      const request = await pendingRequest(bob, "2030-06-10", "2030-06-12");
      await declineLoanRequest(lena, { communityId: alpha.id, requestId: request.id }, notifier, getClient);

      await db.membership.delete({ where: { userId_communityId: { userId: bob.id, communityId: alpha.id } } });

      expect(await listNotifications(bob, getClient)).toEqual([]);
    });

    it("keeps the dates open: the same dates can be requested and approved after the decline", async () => {
      const request = await pendingRequest(bob, "2030-06-10", "2030-06-12");

      await declineLoanRequest(lena, { communityId: alpha.id, requestId: request.id }, notifier, getClient);

      expect(await loansForRequest(request.id)).toHaveLength(0);
      const again = await createLoanRequest(
        cara,
        { communityId: alpha.id, itemId: drill.id, range: range("2030-06-10", "2030-06-12") },
        getClient,
      );
      expect(again).toEqual({ id: expect.any(String) });
      const againId = typeof again === "object" ? again.id : "";
      expect(await approveLoanRequest(lena, { communityId: alpha.id, requestId: againId }, getClient)).toBe("approved");
      expect(await declineNotifications(request.id)).toHaveLength(1);
    });

    it("doesn't notify twice when the same request is declined again", async () => {
      const request = await pendingRequest(bob, "2030-06-10", "2030-06-12");

      expect(await declineLoanRequest(lena, { communityId: alpha.id, requestId: request.id }, notifier, getClient)).toBe(
        "declined",
      );
      expect(await declineLoanRequest(lena, { communityId: alpha.id, requestId: request.id }, notifier, getClient)).toBe(
        "not_found",
      );

      expect(await declineNotifications(request.id)).toHaveLength(1);
    });

    it("doesn't notify twice when two declines of the same request race", async () => {
      const request = await pendingRequest(bob, "2030-06-10", "2030-06-12");

      const results = await Promise.all([
        declineLoanRequest(lena, { communityId: alpha.id, requestId: request.id }, notifier, getClient),
        declineLoanRequest(lena, { communityId: alpha.id, requestId: request.id }, notifier, getClient),
      ]);

      expect([...results].sort()).toEqual(["declined", "not_found"]);
      expect(await declineNotifications(request.id)).toHaveLength(1);
    });

    it("doesn't notify when the request was approved instead", async () => {
      const request = await pendingRequest(bob, "2030-06-10", "2030-06-12");
      await approveLoanRequest(lena, { communityId: alpha.id, requestId: request.id }, getClient);

      expect(await declineLoanRequest(lena, { communityId: alpha.id, requestId: request.id }, notifier, getClient)).toBe(
        "not_found",
      );
      expect(await notificationCountFor(bob)).toBe(0);
    });

    it.each([
      ["the borrower themselves", () => ({ user: bob, communityId: alpha.id })],
      ["another member of the community", () => ({ user: cara, communityId: alpha.id })],
      ["a community admin who doesn't own the item", () => ({ user: dave, communityId: alpha.id })],
      ["a member of another community", () => ({ user: eve, communityId: alpha.id })],
      ["the owner naming a different community", () => ({ user: lena, communityId: beta.id })],
    ])("stores no notification when %s tries to decline", async (_label, scenario) => {
      const request = await pendingRequest(bob, "2030-06-10", "2030-06-12");
      const { user, communityId } = scenario();

      expect(await declineLoanRequest(user, { communityId, requestId: request.id }, notifier, getClient)).toBe("not_found");

      expect(await requestStatus(request.id)).toBe("PENDING");
      expect(await db.notification.count({ where: { userId: { in: [lena.id, bob.id, cara.id, dave.id, eve.id] } } })).toBe(0);
    });
  });

  // ---------- Concurrency (real PostgreSQL, READ COMMITTED) ----------
  //
  // Each test opens a holder transaction on its own connection, starts the
  // competing DAL calls, waits until PostgreSQL reports every competitor
  // blocked on the holder's locks (pg_blocking_pids), and only then commits
  // the holder. The asserted outcome doesn't depend on which competitor
  // acquires the lock first.

  describe("concurrency", () => {
    it(
      "1. two overlapping approvals at the same time: exactly one loan, the other unavailable",
      async () => {
        const first = await pendingRequest(bob, "2030-06-10", "2030-06-12");
        const second = await pendingRequest(cara, "2030-06-11", "2030-06-13");

        const results = await raceAgainstHolder(lockItemForUpdate(drill.id), [
          () => approveLoanRequest(lena, { communityId: alpha.id, requestId: first.id }, competitorClient),
          () => approveLoanRequest(lena, { communityId: alpha.id, requestId: second.id }, competitorClient),
        ]);

        expect([...results].sort()).toEqual(["approved", "unavailable"]);
        expect(await db.loan.count({ where: { itemId: drill.id } })).toBe(1);
        const statuses = [await requestStatus(first.id), await requestStatus(second.id)].sort();
        expect(statuses).toEqual(["APPROVED", "PENDING"]);
      },
      CONCURRENCY_TIMEOUT,
    );

    it(
      "2. the same request approved twice at the same time: one loan, the repeat not_found",
      async () => {
        const request = await pendingRequest(bob, "2030-06-10", "2030-06-12");

        const results = await raceAgainstHolder(lockItemForUpdate(drill.id), [
          () => approveLoanRequest(lena, { communityId: alpha.id, requestId: request.id }, competitorClient),
          () => approveLoanRequest(lena, { communityId: alpha.id, requestId: request.id }, competitorClient),
        ]);

        expect([...results].sort()).toEqual(["approved", "not_found"]);
        expect(await loansForRequest(request.id)).toHaveLength(1);
        expect(await requestStatus(request.id)).toBe("APPROVED");
      },
      CONCURRENCY_TIMEOUT,
    );

    it(
      "3. approve and decline of the same request at the same time: exactly one wins, consistently",
      async () => {
        const request = await pendingRequest(bob, "2030-06-10", "2030-06-12");
        const { notifier, calls } = recordingNotifier();

        const results = await raceAgainstHolder<string>(lockItemForUpdate(drill.id), [
          () => approveLoanRequest(lena, { communityId: alpha.id, requestId: request.id }, competitorClient),
          () => declineLoanRequest(lena, { communityId: alpha.id, requestId: request.id }, notifier, competitorClient),
        ]);

        const sorted = [...results].sort();
        expect([["approved", "not_found"], ["declined", "not_found"]]).toContainEqual(sorted);
        const loans = await loansForRequest(request.id);
        if (sorted.includes("approved")) {
          expect(await requestStatus(request.id)).toBe("APPROVED");
          expect(loans).toHaveLength(1);
          expect(calls).toEqual([]);
        } else {
          expect(await requestStatus(request.id)).toBe("DECLINED");
          expect(loans).toHaveLength(0);
          expect(calls).toHaveLength(1);
        }
      },
      CONCURRENCY_TIMEOUT,
    );

    it(
      "4. a new overlapping request during an approval waits, then is unavailable",
      async () => {
        const approving = await pendingRequest(bob, "2030-06-10", "2030-06-12");

        // The holder does what an approval does: lock the item row first,
        // then mark the request approved and create its loan.
        const results = await raceAgainstHolder(
          async (tx) => {
            await lockItemForUpdate(drill.id)(tx);
            await tx.borrowRequest.update({ where: { id: approving.id }, data: { status: "APPROVED" } });
            await tx.loan.create({
              data: {
                requestId: approving.id,
                itemId: drill.id,
                borrowerId: bob.id,
                lenderId: lena.id,
                startDate: d("2030-06-10"),
                endDate: d("2030-06-12"),
              },
            });
          },
          [
            () =>
              createLoanRequest(
                cara,
                { communityId: alpha.id, itemId: drill.id, range: range("2030-06-12", "2030-06-14") },
                competitorClient,
              ),
          ],
        );

        expect(results).toEqual(["unavailable"]);
        expect(await requestCountFor(cara)).toBe(0);
      },
      CONCURRENCY_TIMEOUT,
    );

    it(
      "5. a blocked range committed during an approval makes the approval unavailable",
      async () => {
        const request = await pendingRequest(bob, "2030-06-10", "2030-06-12");

        // The holder runs the real, merged US-3 addBlockedRange (its
        // FOR SHARE OF i, m lock statement and its insert) inside the held
        // transaction, so its locks stay held until the holder commits.
        const results = await raceAgainstHolder(
          async (tx) => {
            const added = await addBlockedRange(
              lena,
              { communityId: alpha.id, itemId: drill.id, range: { startDate: "2030-06-11", endDate: "2030-06-11", note: null } },
              () => insideHolder(tx),
            );
            expect(added).toEqual({ id: expect.any(String) });
          },
          [() => approveLoanRequest(lena, { communityId: alpha.id, requestId: request.id }, competitorClient)],
        );

        expect(results).toEqual(["unavailable"]);
        expect(await requestStatus(request.id)).toBe("PENDING");
        expect(await loansForRequest(request.id)).toHaveLength(0);
      },
      CONCURRENCY_TIMEOUT,
    );

    it.each([
      ["the borrower", () => bob],
      ["the lender", () => lena],
    ])(
      "6. removing %s's membership during an approval makes it not_found",
      async (_label, leaver) => {
        const request = await pendingRequest(bob, "2030-06-10", "2030-06-12");

        const results = await raceAgainstHolder(
          async (tx) => {
            await tx.membership.delete({ where: { userId_communityId: { userId: leaver().id, communityId: alpha.id } } });
          },
          [() => approveLoanRequest(lena, { communityId: alpha.id, requestId: request.id }, competitorClient)],
        );

        expect(results).toEqual(["not_found"]);
        expect(await requestStatus(request.id)).toBe("PENDING");
        expect(await loansForRequest(request.id)).toHaveLength(0);
      },
      CONCURRENCY_TIMEOUT,
    );
  });
});
