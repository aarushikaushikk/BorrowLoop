import "server-only";
import type { CalendarDate } from "@/lib/dates/calendar-date";

// US-4 AC3 (#10): when an open request stops being shown.
//
// RED stub: types and signatures only. The behavior arrives in the GREEN step.

/** How long an open request without dates stays up. */
export const OPEN_REQUEST_DAYS_WITHOUT_DATES = 14;

/**
 * The instant an open request expires: UTC midnight of the day after
 * `endDate`, or `OPEN_REQUEST_DAYS_WITHOUT_DATES` days after `createdAt`
 * when it has no dates.
 */
export function computeExpiresAt(createdAt: Date, endDate: CalendarDate | null): Date {
  void createdAt;
  void endDate;
  throw new Error("not implemented");
}
