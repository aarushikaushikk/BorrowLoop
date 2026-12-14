import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import type { AuthenticatedUser } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { loanStateOfStatus } from "@/server/dal/loans";
import { canRateLoanState, toTrustScore, type TrustScore } from "@/server/domain/trust-score";

// Ratings after a loan (US-7 #20).
//
// AC1: the two participants of a returned loan rate each other, once each.
// AC2: a trust score is the mean of the ratings a user received, shown at 3+.
// Decided for #20: trust scores count only loans in the community being viewed.
//
// No row locks: RETURNED is terminal, so a returned loan can't change state
// between the read and the insert. The (loanId, raterId) unique constraint
// settles duplicates, including two concurrent submissions.

/** The Prisma surface ratings use. */
export type RatingDb = Pick<PrismaClient, "loan" | "rating">;

/**
 * - `ok`: the rating was stored.
 * - `not_found`: the user isn't a participant of a loan in this community, or
 *   is no longer a member there. Nothing about the loan is revealed.
 * - `not_allowed`: the loan isn't returned yet (or was cancelled).
 * - `already_rated`: this participant has already rated this loan.
 */
export type RateLoanResult = "ok" | "not_found" | "not_allowed" | "already_rated";

/**
 * `user` (from the session) rates the other participant of a loan in
 * `communityId` with `score` (already validated as 1–5).
 *
 * The loan is read in one query scoped to `communityId`, to loans `user` takes
 * part in, and to `user` still being a member there. The rater is `user`; the
 * person rated is the other participant, taken from the loan row, never from
 * input.
 */
export async function rateLoan(
  user: AuthenticatedUser,
  input: { communityId: string; loanId: string; score: number },
  getClient: () => RatingDb = getDb,
): Promise<RateLoanResult> {
  const client = getClient();
  const loan = await client.loan.findFirst({
    where: {
      id: input.loanId,
      OR: [{ borrowerId: user.id }, { lenderId: user.id }],
      item: { communityId: input.communityId, community: { memberships: { some: { userId: user.id } } } },
    },
    select: { id: true, status: true, borrowerId: true, lenderId: true },
  });
  if (!loan) {
    return "not_found";
  }
  if (!canRateLoanState(loanStateOfStatus(loan.status))) {
    return "not_allowed";
  }

  const rateeId = loan.lenderId === user.id ? loan.borrowerId : loan.lenderId;
  // ON CONFLICT DO NOTHING on (loanId, raterId): a repeat inserts nothing.
  const { count } = await client.rating.createMany({
    data: [{ loanId: loan.id, raterId: user.id, rateeId, score: input.score }],
    skipDuplicates: true,
  });
  return count === 1 ? "ok" : "already_rated";
}

/**
 * Trust scores for `userIds` in `communityId`, as `viewer` (from the session)
 * may see them. Every requested ID is in the result.
 *
 * Scoped in the query: only ratings on loans whose item is in `communityId`,
 * and only while `viewer` is a member there. A non-member viewer gets
 * `not_enough` with a count of 0 for everyone, which reveals nothing.
 */
export async function getTrustScores(
  viewer: AuthenticatedUser,
  communityId: string,
  userIds: readonly string[],
  getClient: () => Pick<PrismaClient, "rating"> = getDb,
): Promise<Map<string, TrustScore>> {
  const ids = [...new Set(userIds)];
  const scores = new Map<string, TrustScore>(ids.map((id) => [id, toTrustScore({ count: 0, average: null })]));
  if (ids.length === 0) {
    return scores;
  }

  const rows = await getClient().rating.groupBy({
    by: ["rateeId"],
    where: {
      rateeId: { in: ids },
      loan: { item: { communityId, community: { memberships: { some: { userId: viewer.id } } } } },
    },
    _count: { _all: true },
    _avg: { score: true },
  });
  for (const row of rows) {
    scores.set(row.rateeId, toTrustScore({ count: row._count._all, average: row._avg.score }));
  }
  return scores;
}
