// How long a listing has waited for admin review (US-2). Client-safe: no
// secrets or server-only imports.

const HOUR_MS = 60 * 60 * 1000;

/** The review target: 24 hours. */
export const REVIEW_TARGET_MS = 24 * HOUR_MS;

/**
 * True when `now − submittedAt` is more than REVIEW_TARGET_MS. Exactly 24
 * hours is not over.
 */
export function isOverReviewTarget(submittedAt: Date, now: Date): boolean {
  return now.getTime() - submittedAt.getTime() > REVIEW_TARGET_MS;
}

/** Whole hours a listing has waited, floored and never negative. */
export function hoursWaiting(submittedAt: Date, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - submittedAt.getTime()) / HOUR_MS));
}

/** Whole hours as words: "less than an hour", "1 hour", or "26 hours". */
export function formatHours(hours: number): string {
  if (hours === 0) return "less than an hour";
  return `${hours} ${hours === 1 ? "hour" : "hours"}`;
}
