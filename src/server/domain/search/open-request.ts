import "server-only";
import { toDbDate, type CalendarDate } from "@/lib/dates/calendar-date";

// US-4 AC3 (#10), decided 2026-12-12: when an open request stops being shown.

/** How long an open request without dates stays up. */
export const OPEN_REQUEST_DAYS_WITHOUT_DATES = 14;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The instant an open request expires: UTC midnight of the day after
 * `endDate`, or `OPEN_REQUEST_DAYS_WITHOUT_DATES` days after `createdAt`
 * when it has no dates. Throws a RangeError for an end date that isn't a
 * calendar date.
 */
export function computeExpiresAt(createdAt: Date, endDate: CalendarDate | null): Date {
  if (endDate === null) {
    return new Date(createdAt.getTime() + OPEN_REQUEST_DAYS_WITHOUT_DATES * DAY_MS);
  }
  return new Date(toDbDate(endDate).getTime() + DAY_MS);
}
