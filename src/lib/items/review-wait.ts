// How long a listing has waited for admin review (US-2). Client-safe: no
// secrets or server-only imports.

/**
 * The review target: 24 hours.
 *
 * RED placeholder (Task 3).
 */
export const REVIEW_TARGET_MS = 0;

/**
 * True when `now − submittedAt` is more than REVIEW_TARGET_MS.
 *
 * RED placeholder (Task 3): always false.
 */
export function isOverReviewTarget(submittedAt: Date, now: Date): boolean {
  void submittedAt;
  void now;
  return false;
}

/**
 * Whole hours a listing has waited, floored and never negative.
 *
 * RED placeholder (Task 3): always 0.
 */
export function hoursWaiting(submittedAt: Date, now: Date): number {
  void submittedAt;
  void now;
  return 0;
}
