// Loan request (US-5) validation shared by the server and the browser. No
// secrets or server-only imports belong here.

import { z } from "zod";
import type { CalendarDate } from "@/lib/dates/calendar-date";
import { BLOCKED_RANGE_MESSAGES, parseBlockedRange } from "@/lib/validation/availability";
import { communityIdSchema } from "@/lib/validation/community";

/**
 * User-facing messages for the borrower's request form. The date rules are
 * the same as US-3's blocked ranges, so the wording is shared.
 */
export const LOAN_REQUEST_MESSAGES = {
  startDateInvalid: BLOCKED_RANGE_MESSAGES.startDateInvalid,
  startDatePast: BLOCKED_RANGE_MESSAGES.startDatePast,
  endDateInvalid: BLOCKED_RANGE_MESSAGES.endDateInvalid,
  endDateBeforeStart: BLOCKED_RANGE_MESSAGES.endDateBeforeStart,
} as const;

export type LoanRequestField = "startDate" | "endDate";

/** Validated, inclusive calendar dates for a loan request. */
export type LoanRequestDates = { startDate: CalendarDate; endDate: CalendarDate };

export type LoanRequestDatesResult =
  | { ok: true; value: LoanRequestDates }
  | { ok: false; fieldErrors: Partial<Record<LoanRequestField, string>> };

/** Reads only the two date fields; non-object input reads as both missing. */
const rawDatesSchema = z.object({ startDate: z.unknown(), endDate: z.unknown() });

/**
 * Validates a borrower's requested dates against `today` (the current UTC
 * date, "YYYY-MM-DD").
 *
 * The rules are US-3's blocked-range rules (real calendar dates, inclusive,
 * start not before today, end not before start), so this delegates to
 * `parseBlockedRange` with the two dates and no note. A request has no note, and any
 * other field (a client-supplied `borrowerId`, `status`, …) is never read.
 * Throws a RangeError if `today` isn't a calendar date (a programming error).
 */
export function parseLoanRequestDates(input: unknown, today: CalendarDate): LoanRequestDatesResult {
  const raw = rawDatesSchema.safeParse(input);
  const dates = raw.success ? raw.data : { startDate: undefined, endDate: undefined };

  // `parseBlockedRange` reads its input with a schema that requires all three
  // keys (startDate, endDate, note) to be present; a missing key makes it treat
  // both dates as missing. A request has no note, so pass the key as undefined.
  const result = parseBlockedRange({ startDate: dates.startDate, endDate: dates.endDate, note: undefined }, today);
  if (!result.ok) {
    const fieldErrors: Partial<Record<LoanRequestField, string>> = {};
    if (result.fieldErrors.startDate) fieldErrors.startDate = result.fieldErrors.startDate;
    if (result.fieldErrors.endDate) fieldErrors.endDate = result.fieldErrors.endDate;
    return { ok: false, fieldErrors };
  }
  return { ok: true, value: { startDate: result.value.startDate, endDate: result.value.endDate } };
}

/** A validated approve/decline submission. Everything else comes from the session and the database. */
export type ReviewLoanRequestInput = { requestId: string };

/**
 * Approve and decline take only the request ID. All table IDs share one
 * opaque format (Prisma `cuid()`), so it reuses the community ID schema.
 *
 * Strict: a client-supplied `lenderId`, `borrowerId`, `status` or date is
 * rejected rather than ignored, so it can't be confused with values the
 * server derives. The community ID is validated separately by the US-1
 * access guard.
 */
const reviewLoanRequestSchema = z.strictObject({ requestId: communityIdSchema });

/** Validates an approve/decline submission, or returns `null` for anything else. */
export function parseReviewLoanRequest(input: unknown): ReviewLoanRequestInput | null {
  const parsed = reviewLoanRequestSchema.safeParse(input);
  return parsed.success ? parsed.data : null;
}
