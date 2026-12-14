import "server-only";
import { z } from "zod";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { BorrowRequestStatus } from "@/generated/prisma/enums";
import type { AuthenticatedUser } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { RESERVING_LOAN_STATUSES } from "@/server/dal/loans";
import { assertValidDayRange, decideLoanRequest, hasConflict, type DayRange } from "@/server/domain/booking";
import type { LoanRequestNotifier } from "@/server/notifications/loan-request-notifier";

/** The Prisma surface loan requests use. Every mutation runs in one interactive transaction. */
export type LoanRequestDb = Pick<PrismaClient, "$transaction">;

export type CreateLoanRequestResult = { id: string } | "not_found" | "own_item" | "unavailable";
export type ApproveLoanRequestResult = "approved" | "unavailable" | "not_found";
export type DeclineLoanRequestResult = "declined" | "not_found";

type Tx = Prisma.TransactionClient;

// Concurrency strategy (approved 2026-11-28, compatible with US-3):
//
// Every mutation runs in one READ COMMITTED transaction that takes its row
// locks in a fixed order, one statement per table, so the order never depends
// on a query plan:
//   1. the Item row: FOR SHARE to create a request, FOR UPDATE to approve or
//      decline. US-3's block add/remove share-locks the same row, so blocks,
//      new requests, approvals and declines on one item are serialized against
//      approvals and declines.
//   2. the BorrowRequest row (approve/decline): FOR UPDATE, PENDING only.
//   3. Membership rows: FOR SHARE, the lender's before the borrower's. A
//      membership removal that commits first makes the lock return nothing
//      (not_found); one that starts later waits for this commit.
// Each locking statement also authorizes: it only matches rows the session
// user may act on, and PostgreSQL re-checks its conditions against the latest
// row version after waiting. Availability is read only after the locks, so it
// includes everything committed before them.
//
// Prisma's query API has no row-locking reads, so the locking statements are
// parameterized `Prisma.sql` templates: every value is a bind parameter, and
// only fixed identifiers and enum literals are SQL text. They return IDs only;
// dates are read through the query API so `@db.Date` handling stays Prisma's.

const idRowsSchema = z.array(z.object({ id: z.string() }));
const itemRowsSchema = z.array(z.object({ id: z.string(), ownerId: z.string() }));
const requestRowsSchema = z.array(z.object({ id: z.string(), borrowerId: z.string() }));

/** Step 1 for a new request: share-locks a PUBLISHED item in the community. */
async function lockPublishedItemForRequest(tx: Tx, input: { communityId: string; itemId: string }) {
  const rows = itemRowsSchema.parse(
    await tx.$queryRaw(Prisma.sql`
      SELECT i."id", i."ownerId"
      FROM "Item" i
      WHERE i."id" = ${input.itemId}
        AND i."communityId" = ${input.communityId}
        AND i."status" = 'PUBLISHED'
      FOR SHARE
    `),
  );
  return rows[0] ?? null;
}

/**
 * Step 1 for approve/decline: exclusively locks the request's item, only if
 * the session user owns it, it's PUBLISHED and it's in the community.
 */
async function lockOwnedItemForReview(tx: Tx, userId: string, input: { communityId: string; requestId: string }) {
  const rows = idRowsSchema.parse(
    await tx.$queryRaw(Prisma.sql`
      SELECT i."id"
      FROM "Item" i
      WHERE i."id" = (SELECT r."itemId" FROM "BorrowRequest" r WHERE r."id" = ${input.requestId})
        AND i."communityId" = ${input.communityId}
        AND i."ownerId" = ${userId}
        AND i."status" = 'PUBLISHED'
      FOR UPDATE OF i
    `),
  );
  return rows[0] ?? null;
}

/** Step 2 for approve/decline: exclusively locks the request while it's PENDING. */
async function lockPendingRequest(tx: Tx, input: { requestId: string; itemId: string }) {
  const rows = requestRowsSchema.parse(
    await tx.$queryRaw(Prisma.sql`
      SELECT r."id", r."borrowerId"
      FROM "BorrowRequest" r
      WHERE r."id" = ${input.requestId}
        AND r."itemId" = ${input.itemId}
        AND r."status" = 'PENDING'
      FOR UPDATE
    `),
  );
  return rows[0] ?? null;
}

/** Step 3: share-locks one user's membership in the community. */
async function lockMembership(tx: Tx, userId: string, communityId: string): Promise<boolean> {
  const rows = idRowsSchema.parse(
    await tx.$queryRaw(Prisma.sql`
      SELECT m."id"
      FROM "Membership" m
      WHERE m."userId" = ${userId}
        AND m."communityId" = ${communityId}
      FOR SHARE
    `),
  );
  return rows.length > 0;
}

/**
 * The item's unavailable ranges that touch `range`: reserving loans (approved,
 * picked up or legacy OVERDUE)
 * and lender-blocked ranges. Pending, declined, cancelled and returned
 * bookings reserve nothing. The overlap filter only narrows the read; the
 * decision itself is the domain's.
 */
async function loadUnavailable(tx: Tx, itemId: string, range: DayRange): Promise<DayRange[]> {
  const touching = { startDate: { lte: range.endDate }, endDate: { gte: range.startDate } };
  const loans = await tx.loan.findMany({
    where: { itemId, status: { in: [...RESERVING_LOAN_STATUSES] }, ...touching },
    select: { startDate: true, endDate: true },
  });
  const blocks = await tx.availability.findMany({
    where: { itemId, ...touching },
    select: { startDate: true, endDate: true },
  });
  return [...loans, ...blocks];
}

/**
 * Creates a PENDING loan request by `user` (from the session) for an item in
 * `communityId`.
 *
 * - The range is validated before any database access (RangeError).
 * - "not_found" unless the item is PUBLISHED, in `communityId`, and `user` is
 *   a member of that community.
 * - "own_item" when `user` owns the item (AC4), whatever the dates.
 * - "unavailable" when the range overlaps a reserving loan or a blocked
 *   range (AC1). Overlapping PENDING requests are allowed.
 * Nothing is written unless the result is `{ id }`.
 */
export async function createLoanRequest(
  user: AuthenticatedUser,
  input: { communityId: string; itemId: string; range: DayRange },
  getClient: () => LoanRequestDb = getDb,
): Promise<CreateLoanRequestResult> {
  assertValidDayRange(input.range);

  return getClient().$transaction(async (tx): Promise<CreateLoanRequestResult> => {
    const item = await lockPublishedItemForRequest(tx, input);
    if (!item) {
      return "not_found";
    }
    if (!(await lockMembership(tx, user.id, input.communityId))) {
      return "not_found";
    }

    const decision = decideLoanRequest({
      requesterId: user.id,
      ownerId: item.ownerId,
      range: input.range,
      unavailable: await loadUnavailable(tx, item.id, input.range),
    });
    if (decision !== "ok") {
      return decision;
    }

    return tx.borrowRequest.create({
      data: {
        itemId: item.id,
        borrowerId: user.id,
        startDate: input.range.startDate,
        endDate: input.range.endDate,
      },
      select: { id: true },
    });
  });
}

/**
 * Approves a PENDING request on `user`'s own item and creates its loan (AC2).
 *
 * - "not_found" (nothing written) unless `user` owns the request's PUBLISHED
 *   item in `communityId`, the request is still PENDING, and both the lender
 *   and the borrower are members of that community. A repeated or concurrent
 *   approval of the same request is "not_found" once the first commits.
 * - "unavailable" (request left PENDING) when its dates now overlap an
 *   reserving loan or a blocked range, re-checked under the locks.
 * The loan's borrower and dates come from the stored request, and the lender
 * is the session user. Other overlapping requests stay PENDING.
 */
export async function approveLoanRequest(
  user: AuthenticatedUser,
  input: { communityId: string; requestId: string },
  getClient: () => LoanRequestDb = getDb,
): Promise<ApproveLoanRequestResult> {
  return getClient().$transaction(async (tx): Promise<ApproveLoanRequestResult> => {
    const item = await lockOwnedItemForReview(tx, user.id, input);
    if (!item) {
      return "not_found";
    }
    const locked = await lockPendingRequest(tx, { requestId: input.requestId, itemId: item.id });
    if (!locked) {
      return "not_found";
    }
    if (!(await lockMembership(tx, user.id, input.communityId))) {
      return "not_found";
    }
    if (!(await lockMembership(tx, locked.borrowerId, input.communityId))) {
      return "not_found";
    }

    const request = await tx.borrowRequest.findUniqueOrThrow({
      where: { id: locked.id },
      select: { startDate: true, endDate: true },
    });
    if (hasConflict(request, await loadUnavailable(tx, item.id, request))) {
      return "unavailable";
    }

    const { count } = await tx.borrowRequest.updateMany({
      where: { id: locked.id, status: BorrowRequestStatus.PENDING },
      data: { status: BorrowRequestStatus.APPROVED },
    });
    if (count !== 1) {
      return "not_found";
    }
    await tx.loan.create({
      data: {
        requestId: locked.id,
        itemId: item.id,
        borrowerId: locked.borrowerId,
        lenderId: user.id,
        startDate: request.startDate,
        endDate: request.endDate,
      },
    });
    return "approved";
  });
}

/**
 * Declines a PENDING request on `user`'s own item (AC3). No loan is created,
 * so the dates stay open.
 *
 * - "not_found" (nothing written, no notification) unless `user` owns the
 *   request's PUBLISHED item in `communityId`, is still a member there, and
 *   the request is PENDING.
 * - `notifier.requestDeclined` runs inside the same transaction, with the
 *   borrower read from the locked request row and the community the locked
 *   item belongs to. If it throws, the decline is
 *   rolled back and the error propagates.
 */
export async function declineLoanRequest(
  user: AuthenticatedUser,
  input: { communityId: string; requestId: string },
  notifier: LoanRequestNotifier,
  getClient: () => LoanRequestDb = getDb,
): Promise<DeclineLoanRequestResult> {
  return getClient().$transaction(async (tx): Promise<DeclineLoanRequestResult> => {
    const item = await lockOwnedItemForReview(tx, user.id, input);
    if (!item) {
      return "not_found";
    }
    const locked = await lockPendingRequest(tx, { requestId: input.requestId, itemId: item.id });
    if (!locked) {
      return "not_found";
    }
    if (!(await lockMembership(tx, user.id, input.communityId))) {
      return "not_found";
    }

    const { count } = await tx.borrowRequest.updateMany({
      where: { id: locked.id, status: BorrowRequestStatus.PENDING },
      data: { status: BorrowRequestStatus.DECLINED },
    });
    if (count !== 1) {
      return "not_found";
    }
    await notifier.requestDeclined(tx, {
      recipientId: locked.borrowerId,
      communityId: input.communityId,
      requestId: locked.id,
      itemId: item.id,
    });
    return "declined";
  });
}
