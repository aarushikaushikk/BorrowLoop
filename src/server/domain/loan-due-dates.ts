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
//
// RED stub: types and signatures only. The behavior arrives in the GREEN step.

/** The loan fields these rules read. */
export type DueDateLoan = { state: LoanState; endDate: Date };

/** Whether `loan` is PICKED_UP and its end date is the UTC day after `now`. */
export function isDueTomorrow(loan: DueDateLoan, now: Date): boolean {
  void loan;
  void now;
  throw new Error("not implemented");
}

/** Whether `loan` is PICKED_UP and the UTC day of `now` is after its end date. */
export function isOverdue(loan: DueDateLoan, now: Date): boolean {
  void loan;
  void now;
  throw new Error("not implemented");
}
