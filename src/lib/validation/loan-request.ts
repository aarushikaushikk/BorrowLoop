// Loan request (US-5) validation shared by the server and the browser. No
// secrets or server-only imports belong here.

import { z } from "zod";
import type { CalendarDate } from "@/lib/dates/calendar-date";
import { BLOCKED_RANGE_MESSAGES } from "@/lib/validation/availability";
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

/** RED placeholder (cycle 4): rejects everything with no field errors. */
export function parseLoanRequestDates(_input: unknown, _today: CalendarDate): LoanRequestDatesResult {
  return { ok: false, fieldErrors: {} };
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
