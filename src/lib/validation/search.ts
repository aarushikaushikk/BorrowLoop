// Plain-words search and open requests (US-4 #10): validation shared by the
// server and the browser. No secrets or server-only imports belong here.
//
// RED stub: types and signatures only. The behavior arrives in the GREEN step.

import type { CalendarDate } from "@/lib/dates/calendar-date";

/** Search text length after trimming. */
export const QUERY_MIN = 2;
export const QUERY_MAX = 200;

/** Open request description length after trimming. */
export const OPEN_REQUEST_DESCRIPTION_MAX = 500;

export const SEARCH_MESSAGES = {
  queryTooShort: `Describe what you need in at least ${QUERY_MIN} characters.`,
  queryTooLong: `Keep it to ${QUERY_MAX} characters or fewer.`,
} as const;

export const OPEN_REQUEST_MESSAGES = {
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

/** Validates the search page's search params (`q`, `startDate`, `endDate`) against `today`. */
export function parseSearchInput(input: unknown, today: CalendarDate): SearchInputResult {
  void input;
  void today;
  throw new Error("not implemented");
}

/** Validates the open request form against `today`. */
export function parseOpenRequestInput(input: unknown, today: CalendarDate): OpenRequestInputResult {
  void input;
  void today;
  throw new Error("not implemented");
}

/** Validates the open request ID from the Close form, or returns `null`. */
export function parseOpenRequestId(input: unknown): string | null {
  void input;
  throw new Error("not implemented");
}
