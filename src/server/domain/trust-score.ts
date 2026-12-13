import "server-only";
import type { LoanState } from "@/server/domain/loan-lifecycle";

// Pure rating rules (US-7 #20). No I/O, so they can be unit tested directly.
//
// Decided for #20: the two participants of a returned loan rate each other
// once, 1–5. A user's trust score is the mean of the ratings they received in
// one community, shown only once there are at least three.

/** The allowed scores, lowest first. */
export const RATING_SCORES = [1, 2, 3, 4, 5] as const;

/** How many ratings a user needs before their average is shown (AC2). */
export const MIN_RATINGS_FOR_TRUST_SCORE = 3;

/**
 * - `score`: at least three ratings; `average` is rounded to one decimal.
 * - `not_enough`: fewer than three, so no average is shown.
 */
export type TrustScore = { kind: "score"; average: number; count: number } | { kind: "not_enough"; count: number };

/** A trust score from a user's rating count and mean score (null with no ratings). */
export function toTrustScore(input: { count: number; average: number | null }): TrustScore {
  if (input.count < MIN_RATINGS_FOR_TRUST_SCORE || input.average === null) {
    return { kind: "not_enough", count: input.count };
  }
  return { kind: "score", average: Math.round(input.average * 10) / 10, count: input.count };
}

/** Ratings are allowed only once the loan is returned (AC1). */
export function canRateLoanState(state: LoanState): boolean {
  return state === "RETURNED";
}
