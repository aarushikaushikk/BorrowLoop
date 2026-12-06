// Admin review of new listings (US-2): the fixed rejection reasons and the
// decision schema. Client-safe: no secrets or server-only imports.

import { z } from "zod";

/**
 * The fixed rejection reason codes.
 *
 * RED placeholder (Task 3): empty.
 */
export const REVIEW_REASON_CODES = [] as const;

export type ReviewReasonCode = (typeof REVIEW_REASON_CODES)[number];

/**
 * Lender-facing label for each rejection reason.
 *
 * RED placeholder (Task 3): empty.
 */
export const REVIEW_REASON_LABELS = {} satisfies Record<ReviewReasonCode, string>;

/**
 * Longest admin note, in characters after trimming.
 *
 * RED placeholder (Task 3).
 */
export const REVIEW_NOTE_MAX = 0;

/** An admin's validated decision on a listing awaiting review. */
export type ReviewDecision =
  | { decision: "approve" }
  | { decision: "reject"; reason: ReviewReasonCode; note: string | null };

/**
 * Validates an admin's review decision from untrusted form input.
 *
 * RED placeholder (Task 3): rejects everything.
 */
export const reviewDecisionSchema = z.custom<ReviewDecision>(() => false);
