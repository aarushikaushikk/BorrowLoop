import "server-only";
import type { LoanState } from "@/server/domain/loan-lifecycle";

// Pure due-date rules for US-6 (#12): the daily "due tomorrow" reminder (AC2)
// and the overdue indicator (AC3). No I/O and no Prisma, so they can be unit
// tested directly.
//
// PROVISIONAL, pending team confirmation (Aarushi):
// - Only PICKED_UP loans are eligible: the borrower has the item.
// - Days are UTC calendar days, like US-5's `todayUtc`, because Community has
//   no time zone yet.
// - `endDate` is a `@db.Date` value (UTC midnight) and is the last day of the
//   loan, inclusive.

/** The loan fields these rules read. */
export type DueDateLoan = { state: LoanState; endDate: Date };

/** The UTC calendar day of `instant`, as a count of days since the Unix epoch. */
function utcDayNumber(instant: Date): number {
  return Math.floor(
    Date.UTC(instant.getUTCFullYear(), instant.getUTCMonth(), instant.getUTCDate()) / 86_400_000,
  );
}

/** Whether `loan` is PICKED_UP and its end date is the UTC day after `now`. */
export function isDueTomorrow(loan: DueDateLoan, now: Date): boolean {
  return loan.state === "PICKED_UP" && utcDayNumber(loan.endDate) === utcDayNumber(now) + 1;
}

/** Whether `loan` is PICKED_UP and the UTC day of `now` is after its end date. */
export function isOverdue(loan: DueDateLoan, now: Date): boolean {
  return loan.state === "PICKED_UP" && utcDayNumber(now) > utcDayNumber(loan.endDate);
}
