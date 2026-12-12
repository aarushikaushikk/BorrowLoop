import "server-only";
import type { CalendarDate } from "@/lib/dates/calendar-date";
import type { SearchRange } from "@/server/domain/search/types";

// US-4 AC1 (#10): turns a plain-words need such as "something to hang shelves
// this Saturday" into search terms and an optional date range.
//
// RED stub: types and signatures only. The behavior arrives in the GREEN step.

/**
 * - `past`: the text names a date before today.
 * - `end_before_start`: "from X to Y" with Y before X.
 */
export type QueryDateError = "past" | "end_before_start";

export type ParsedSearchQuery = {
  /** Lowercase words left after removing punctuation, stop words and date words. */
  terms: string[];
  /** The dates the text asks for, or `null` when it names none (or names invalid ones). */
  range: SearchRange | null;
  dateError: QueryDateError | null;
};

export function parseSearchQuery(text: string, today: CalendarDate): ParsedSearchQuery {
  void text;
  void today;
  throw new Error("not implemented");
}
