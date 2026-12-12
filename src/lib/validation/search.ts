// Plain-words search and open requests (US-4 #10): validation shared by the
// server and the browser. No secrets or server-only imports belong here.

import { z } from "zod";
import type { CalendarDate } from "@/lib/dates/calendar-date";
import { communityIdSchema } from "@/lib/validation/community";
import { normalizeLineBreaks } from "@/lib/validation/listing";
import { parseLoanRequestDates } from "@/lib/validation/loan-request";

/** Search text length after trimming. */
export const QUERY_MIN = 2;
export const QUERY_MAX = 200;

/** Open request description length after trimming. */
export const OPEN_REQUEST_DESCRIPTION_MAX = 500;

export const SEARCH_MESSAGES = {
  queryInvalid: "Describe what you need as text.",
  queryTooShort: `Describe what you need in at least ${QUERY_MIN} characters.`,
  queryTooLong: `Keep it to ${QUERY_MAX} characters or fewer.`,
} as const;

export const OPEN_REQUEST_MESSAGES = {
  invalid: "We couldn't read that request. Refresh the page and try again.",
  descriptionRequired: "Describe what you're looking for.",
  descriptionTooLong: `Keep the description to ${OPEN_REQUEST_DESCRIPTION_MAX} characters or fewer.`,
} as const;

type DateField = "startDate" | "endDate";
export type SearchField = "q" | DateField;
export type OpenRequestField = "description" | DateField;

/** A submitted search. Dates are both set (from the form, overriding the text) or both null. */
export type SearchInput = { q: string; startDate: CalendarDate | null; endDate: CalendarDate | null };

/**
 * - `ok` with `value: null`: nothing was searched yet (no text, no dates).
 * - `ok` with a value: a valid search.
 * - not ok: one user-facing message per field.
 */
export type SearchInputResult =
  { ok: true; value: SearchInput | null } | { ok: false; fieldErrors: Partial<Record<SearchField, string>> };

export type OpenRequestInput = {
  description: string;
  startDate: CalendarDate | null;
  endDate: CalendarDate | null;
};

export type OpenRequestInputResult =
  { ok: true; value: OpenRequestInput } | { ok: false; fieldErrors: Partial<Record<OpenRequestField, string>> };

type Dates = { startDate: CalendarDate | null; endDate: CalendarDate | null };
type DatesResult = { ok: true; value: Dates } | { ok: false; fieldErrors: Partial<Record<DateField, string>> };

/** Absent, null and empty fields count as not given (an empty date input submits ""). */
function isBlank(value: unknown): boolean {
  return value === undefined || value === null || value === "";
}

/**
 * An optional inclusive date range: both blank means none; otherwise the loan
 * request rules apply (real dates, start not before today, end not before
 * start), so a lone date reports the other as missing.
 */
function parseOptionalDates(startDate: unknown, endDate: unknown, today: CalendarDate): DatesResult {
  if (isBlank(startDate) && isBlank(endDate)) {
    return { ok: true, value: { startDate: null, endDate: null } };
  }
  const dates = parseLoanRequestDates({ startDate, endDate }, today);
  return dates.ok ? { ok: true, value: dates.value } : { ok: false, fieldErrors: dates.fieldErrors };
}

/** Any value, and the key may be absent (Zod 4 otherwise requires the key). */
const anyField = z.unknown().optional();

/** Reads only the named fields; non-object input reads as all missing. */
const rawSearchSchema = z.object({ q: anyField, startDate: anyField, endDate: anyField });

/**
 * Validates the search page's search params (`q`, `startDate`, `endDate`)
 * against `today` (UTC, "YYYY-MM-DD"). The text is trimmed and must be
 * 2–200 characters. A repeated param arrives as an array and is rejected.
 */
export function parseSearchInput(input: unknown, today: CalendarDate): SearchInputResult {
  const raw = rawSearchSchema.safeParse(input);
  const fields = raw.success ? raw.data : { q: undefined, startDate: undefined, endDate: undefined };

  const fieldErrors: Partial<Record<SearchField, string>> = {};
  let q = "";
  if (typeof fields.q === "string") {
    q = fields.q.trim();
  } else if (!isBlank(fields.q)) {
    fieldErrors.q = SEARCH_MESSAGES.queryInvalid;
  }

  const datesGiven = !isBlank(fields.startDate) || !isBlank(fields.endDate);
  if (q === "" && !datesGiven && !fieldErrors.q) {
    return { ok: true, value: null };
  }

  if (!fieldErrors.q && q.length < QUERY_MIN) {
    fieldErrors.q = SEARCH_MESSAGES.queryTooShort;
  } else if (q.length > QUERY_MAX) {
    fieldErrors.q = SEARCH_MESSAGES.queryTooLong;
  }

  const dates = parseOptionalDates(fields.startDate, fields.endDate, today);
  if (!dates.ok) Object.assign(fieldErrors, dates.fieldErrors);

  if (!dates.ok || Object.keys(fieldErrors).length > 0) {
    return { ok: false, fieldErrors };
  }
  return { ok: true, value: { q, ...dates.value } };
}

/**
 * Strict: only these three fields. A client-supplied `requesterId`,
 * `communityId` or `status` is rejected rather than ignored, so it can't be
 * confused with values the server derives.
 */
const rawOpenRequestSchema = z.strictObject({ description: anyField, startDate: anyField, endDate: anyField });

/**
 * Validates the open request form against `today`: a description of 1–500
 * characters after normalizing line breaks and trimming, and an optional
 * date range with the loan request rules.
 */
export function parseOpenRequestInput(input: unknown, today: CalendarDate): OpenRequestInputResult {
  const raw = rawOpenRequestSchema.safeParse(input);
  if (!raw.success) {
    return { ok: false, fieldErrors: { description: OPEN_REQUEST_MESSAGES.invalid } };
  }

  const fieldErrors: Partial<Record<OpenRequestField, string>> = {};
  const description = typeof raw.data.description === "string" ? normalizeLineBreaks(raw.data.description).trim() : "";
  if (description === "") {
    fieldErrors.description = OPEN_REQUEST_MESSAGES.descriptionRequired;
  } else if (description.length > OPEN_REQUEST_DESCRIPTION_MAX) {
    fieldErrors.description = OPEN_REQUEST_MESSAGES.descriptionTooLong;
  }

  const dates = parseOptionalDates(raw.data.startDate, raw.data.endDate, today);
  if (!dates.ok) Object.assign(fieldErrors, dates.fieldErrors);

  if (!dates.ok || Object.keys(fieldErrors).length > 0) {
    return { ok: false, fieldErrors };
  }
  return { ok: true, value: { description, ...dates.value } };
}

/**
 * The open request ID from the Close form, or `null`. All table IDs share one
 * opaque format, so it reuses the community ID schema. Access is checked in
 * the query.
 */
export function parseOpenRequestId(input: unknown): string | null {
  const parsed = communityIdSchema.safeParse(input);
  return parsed.success ? parsed.data : null;
}
