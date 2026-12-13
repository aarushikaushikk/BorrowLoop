import "server-only";
import { z } from "zod";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { BorrowRequestStatus, LoanStatus } from "@/generated/prisma/enums";
import type { AuthenticatedUser } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { isOverdue } from "@/server/domain/loan-due-dates";
import { decideLoanTransition, type LoanActor, type LoanState } from "@/server/domain/loan-lifecycle";

// Loans after approval (US-6 #12): pickup, return, borrower cancellation, and
// the participant-only "My loans" list.
//
// Stored statuses map onto the lifecycle (src/server/domain/loan-lifecycle.ts):
// ACTIVE is "Approved", and the legacy OVERDUE (never written) reads as
// PICKED_UP. Overdue itself is computed (loan-due-dates.ts), never stored.
//
// Concurrency: one READ COMMITTED transaction locks the loan row FOR UPDATE,
// then share-locks the acting user's membership, the same membership lock US-5
// takes. The locking statements also authorize: they match only a loan in
// `communityId` that the session user takes part in, and PostgreSQL re-checks
// them against the latest row version after waiting. The write is conditional
// on the status that was read, so two racing actions can't both apply.
// Prisma's query API has no row-locking reads, so those two statements are
// parameterized `Prisma.sql` templates: every value is a bind parameter.

/** The Prisma surface loans use. Every mutation runs in one interactive transaction. */
export type LoanDb = Pick<PrismaClient, "$transaction" | "loan">;

/** The actions a participant can take on a loan from "My loans". */
export type LoanTransitionAction = "confirmPickup" | "confirmReturn" | "cancel";

/**
 * - `ok`: the loan moved to its next state.
 * - `not_found`: the user isn't a participant of a loan in this community, or
 *   is no longer a member there. Nothing about the loan is revealed.
 * - `not_allowed`: the loan exists for this participant, but the lifecycle
 *   refuses the action from its current state or by this participant.
 */
export type TransitionLoanResult = "ok" | "not_found" | "not_allowed";

type LoanViewState = Extract<LoanState, "APPROVED" | "PICKED_UP" | "RETURNED" | "CANCELLED">;

/** One loan on the session user's "My loans" page. */
export type MyLoan = {
  id: string;
  /** The loan's request ID: the key of its chat thread (US-9), which spans request and loan. */
  requestId: string;
  /** The session user's side of the loan. */
  role: LoanActor;
  state: LoanViewState;
  item: { id: string; title: string };
  /** The other participant's display name (never an email). */
  otherPartyName: string | null;
  /** The other participant's user ID, for looking up their trust score on the server. Never rendered. */
  otherPartyId: string;
  /** The score the session user gave this loan (US-7), or null if they haven't rated it. */
  myRating: number | null;
  startDate: Date;
  endDate: Date;
  overdue: boolean;
};

/**
 * Stored statuses whose dates stay reserved: approved, picked up, and the
 * legacy OVERDUE. Returned and cancelled loans free their dates (US-5, US-6).
 */
export const RESERVING_LOAN_STATUSES: readonly LoanStatus[] = [
  LoanStatus.ACTIVE,
  LoanStatus.PICKED_UP,
  LoanStatus.OVERDUE,
];

type Tx = Prisma.TransactionClient;

/** The lifecycle state of a stored loan status. */
export function loanStateOfStatus(status: LoanStatus): LoanViewState {
  return STATE_OF_STATUS[status];
}

const STATE_OF_STATUS: Record<LoanStatus, LoanViewState> = {
  ACTIVE: "APPROVED",
  PICKED_UP: "PICKED_UP",
  OVERDUE: "PICKED_UP",
  RETURNED: "RETURNED",
  CANCELLED: "CANCELLED",
};

/** The stored status for each state a loan action can lead to. */
const STATUS_OF_STATE: Partial<Record<LoanState, LoanStatus>> = {
  PICKED_UP: LoanStatus.PICKED_UP,
  RETURNED: LoanStatus.RETURNED,
  CANCELLED: LoanStatus.CANCELLED,
};

const lockedLoanRowsSchema = z.array(
  z.object({ id: z.string(), status: z.enum(LoanStatus), borrowerId: z.string(), lenderId: z.string() }),
);
const idRowsSchema = z.array(z.object({ id: z.string() }));

/** Locks a loan in `communityId` that `userId` takes part in, or returns null. */
async function lockParticipantLoan(tx: Tx, userId: string, input: { communityId: string; loanId: string }) {
  const rows = lockedLoanRowsSchema.parse(
    await tx.$queryRaw(Prisma.sql`
      SELECT l."id", l."status"::text AS "status", l."borrowerId", l."lenderId"
      FROM "Loan" l
      JOIN "Item" i ON i."id" = l."itemId"
      WHERE l."id" = ${input.loanId}
        AND i."communityId" = ${input.communityId}
        AND (l."borrowerId" = ${userId} OR l."lenderId" = ${userId})
      FOR UPDATE OF l
    `),
  );
  return rows[0] ?? null;
}

/** Share-locks one user's membership in the community. */
export async function lockMembership(tx: Tx, userId: string, communityId: string): Promise<boolean> {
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
 * Applies a pickup, return or cancel by `user` (from the session) to a loan in
 * `communityId` (AC1).
 *
 * - "not_found" (nothing written) unless `user` is the loan's lender or
 *   borrower, the loan's item is in `communityId`, and `user` is still a
 *   member there.
 * - "not_allowed" (nothing written) when the lifecycle refuses the action from
 *   the loan's current state or by this participant.
 * The actor comes from the stored loan, never from input. Pickup records
 * `pickedUpAt` and return records `returnedAt`, both as `now`.
 */
export async function transitionLoan(
  user: AuthenticatedUser,
  input: { communityId: string; loanId: string; action: LoanTransitionAction },
  now: Date = new Date(),
  getClient: () => LoanDb = getDb,
): Promise<TransitionLoanResult> {
  return getClient().$transaction(async (tx): Promise<TransitionLoanResult> => {
    const loan = await lockParticipantLoan(tx, user.id, input);
    if (!loan) {
      return "not_found";
    }
    if (!(await lockMembership(tx, user.id, input.communityId))) {
      return "not_found";
    }

    const decision = decideLoanTransition({
      from: STATE_OF_STATUS[loan.status],
      action: input.action,
      actor: loan.lenderId === user.id ? "lender" : "borrower",
    });
    const nextStatus = decision.ok ? STATUS_OF_STATE[decision.to] : undefined;
    if (!nextStatus) {
      return "not_allowed";
    }

    const { count } = await tx.loan.updateMany({
      where: { id: loan.id, status: loan.status },
      data: {
        status: nextStatus,
        ...(nextStatus === LoanStatus.PICKED_UP ? { pickedUpAt: now } : {}),
        ...(nextStatus === LoanStatus.RETURNED ? { returnedAt: now } : {}),
      },
    });
    return count === 1 ? "ok" : "not_allowed";
  });
}

/** One of the session user's own pending requests on "My loans". */
export type MyPendingRequest = {
  id: string;
  item: { id: string; title: string };
  startDate: Date;
  endDate: Date;
};

const lockedRequestRowsSchema = z.array(
  z.object({ id: z.string(), status: z.enum(BorrowRequestStatus), borrowerId: z.string() }),
);

/** The lifecycle state of a request that hasn't become a loan. An approved request is cancelled through its loan. */
const STATE_OF_REQUEST_STATUS: Partial<Record<BorrowRequestStatus, LoanState>> = {
  PENDING: "REQUESTED",
  DECLINED: "DECLINED",
  CANCELLED: "CANCELLED",
};

/**
 * Locks a request in `communityId` whose borrower or item owner is `userId`,
 * or returns null. Only the request row is locked, so it never waits behind
 * an approval's item lock while holding something the approval needs.
 */
async function lockParticipantRequest(tx: Tx, userId: string, input: { communityId: string; requestId: string }) {
  const rows = lockedRequestRowsSchema.parse(
    await tx.$queryRaw(Prisma.sql`
      SELECT r."id", r."status"::text AS "status", r."borrowerId"
      FROM "BorrowRequest" r
      JOIN "Item" i ON i."id" = r."itemId"
      WHERE r."id" = ${input.requestId}
        AND i."communityId" = ${input.communityId}
        AND (r."borrowerId" = ${userId} OR i."ownerId" = ${userId})
      FOR UPDATE OF r
    `),
  );
  return rows[0] ?? null;
}

/**
 * The borrower cancels their own pending request (AC1: Requested → Cancelled).
 *
 * - "not_found" (nothing written) unless `user` is the request's borrower or
 *   the item's owner, the item is in `communityId`, and `user` is still a
 *   member there.
 * - "not_allowed" (nothing written) when the lifecycle refuses: the lender
 *   can't cancel, and a request that's approved (now a loan), declined or
 *   cancelled can't be cancelled here.
 * An approval waiting on the same request sees it CANCELLED and creates no
 * loan; a cancel waiting on an approval sees it APPROVED and refuses.
 */
export async function cancelLoanRequest(
  user: AuthenticatedUser,
  input: { communityId: string; requestId: string },
  getClient: () => Pick<PrismaClient, "$transaction"> = getDb,
): Promise<TransitionLoanResult> {
  return getClient().$transaction(async (tx): Promise<TransitionLoanResult> => {
    const request = await lockParticipantRequest(tx, user.id, input);
    if (!request) {
      return "not_found";
    }
    if (!(await lockMembership(tx, user.id, input.communityId))) {
      return "not_found";
    }

    const from = STATE_OF_REQUEST_STATUS[request.status];
    const decision = from
      ? decideLoanTransition({
          from,
          action: "cancel",
          actor: request.borrowerId === user.id ? "borrower" : "lender",
        })
      : null;
    if (!decision?.ok) {
      return "not_allowed";
    }

    const { count } = await tx.borrowRequest.updateMany({
      where: { id: request.id, status: BorrowRequestStatus.PENDING },
      data: { status: BorrowRequestStatus.CANCELLED },
    });
    return count === 1 ? "ok" : "not_allowed";
  });
}

/**
 * The session user's pending requests in `communityId`, as the borrower,
 * soonest start first. Scoped in the query: the user's own PENDING requests,
 * for items in `communityId`, while the user is a member there.
 */
export async function listMyPendingRequests(
  user: AuthenticatedUser,
  communityId: string,
  getClient: () => Pick<PrismaClient, "borrowRequest"> = getDb,
): Promise<MyPendingRequest[]> {
  return getClient().borrowRequest.findMany({
    where: {
      borrowerId: user.id,
      status: BorrowRequestStatus.PENDING,
      item: { communityId, community: { memberships: { some: { userId: user.id } } } },
    },
    orderBy: [{ startDate: "asc" }, { id: "asc" }],
    select: { id: true, startDate: true, endDate: true, item: { select: { id: true, title: true } } },
  });
}

/**
 * The session user's loans in `communityId`, as lender or borrower, newest
 * start date first (AC1, AC3).
 *
 * Scoped in the query: only loans `user` takes part in, whose item is in
 * `communityId`, while `user` is a member of that community. The other
 * participant appears by display name only (their ID is for server-side
 * lookups). `myRating` is the session user's own score, if any. `overdue` is computed for `now`,
 * the same for both sides.
 */
export async function listMyLoans(
  user: AuthenticatedUser,
  communityId: string,
  now: Date,
  getClient: () => LoanDb = getDb,
): Promise<MyLoan[]> {
  const rows = await getClient().loan.findMany({
    where: {
      OR: [{ borrowerId: user.id }, { lenderId: user.id }],
      item: { communityId, community: { memberships: { some: { userId: user.id } } } },
    },
    orderBy: [{ startDate: "desc" }, { id: "asc" }],
    select: {
      id: true,
      requestId: true,
      status: true,
      lenderId: true,
      borrowerId: true,
      startDate: true,
      endDate: true,
      item: { select: { id: true, title: true } },
      lender: { select: { name: true } },
      borrower: { select: { name: true } },
      // Only the session user's own rating; never the other participant's.
      ratings: { where: { raterId: user.id }, select: { score: true }, take: 1 },
    },
  });

  return rows.map((row) => {
    const role: LoanActor = row.lenderId === user.id ? "lender" : "borrower";
    const state = STATE_OF_STATUS[row.status];
    return {
      id: row.id,
      requestId: row.requestId,
      role,
      state,
      item: { id: row.item.id, title: row.item.title },
      otherPartyName: role === "lender" ? row.borrower.name : row.lender.name,
      otherPartyId: role === "lender" ? row.borrowerId : row.lenderId,
      myRating: row.ratings[0]?.score ?? null,
      startDate: row.startDate,
      endDate: row.endDate,
      overdue: isOverdue({ state, endDate: row.endDate }, now),
    };
  });
}
