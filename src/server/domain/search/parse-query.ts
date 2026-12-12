import "server-only";
import { fromDbDate, isCalendarDate, toDbDate, type CalendarDate } from "@/lib/dates/calendar-date";
import type { SearchRange } from "@/server/domain/search/types";

// US-4 AC1 (#10): turns a plain-words need such as "something to hang shelves
// this Saturday" into search terms and an optional date range. No AI and no
// date library: only the few date forms below are understood.
//
// Dates:
// - "today", "tomorrow"
// - "<weekday>", "this/on <weekday>" (today counts), "next <weekday>" (a week later)
// - "weekend", "this weekend" (the coming Saturday and Sunday), "next weekend"
// - "YYYY-MM-DD"; one in the past is rejected
// - "Dec 20" / "December 20"; one already past this year means next year's
// - any two of these joined by "to", "until" or "-", optionally after "from"
// The first date (or range) found is used. Every date word is dropped from
// the terms, even an unreadable one such as "2027-02-30".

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

/** Filler words that say nothing about the item. */
const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "any",
  "anything",
  "at",
  "borrow",
  "can",
  "could",
  "for",
  "from",
  "i",
  "in",
  "is",
  "it",
  "looking",
  "me",
  "my",
  "need",
  "next",
  "of",
  "on",
  "or",
  "please",
  "some",
  "someone",
  "something",
  "the",
  "this",
  "to",
  "until",
  "want",
  "with",
]);

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const;

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"] as const;

const DAY_MS = 24 * 60 * 60 * 1000;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function addDays(day: CalendarDate, days: number): CalendarDate {
  return fromDbDate(new Date(toDbDate(day).getTime() + days * DAY_MS));
}

function weekdayOf(day: CalendarDate): number {
  return toDbDate(day).getUTCDay();
}

/** 0–6 for a weekday name or its three-letter form, otherwise -1. */
function weekdayIndex(word: string | undefined): number {
  if (!word) return -1;
  return WEEKDAYS.findIndex((name) => name === word || name.slice(0, 3) === word);
}

/** 1–12 for a month name or its three-letter form ("sept" too), otherwise 0. */
function monthNumber(word: string | undefined): number {
  if (!word || word.length < 3) return 0;
  const index = MONTHS.findIndex((month) => word.startsWith(month) && (word.length === 3 || word === fullMonth(month)));
  return index + 1;
}

function fullMonth(short: string): string {
  const names: Record<string, string> = {
    jan: "january",
    feb: "february",
    mar: "march",
    apr: "april",
    may: "may",
    jun: "june",
    jul: "july",
    aug: "august",
    sep: "september",
    oct: "october",
    nov: "november",
    dec: "december",
  };
  return names[short] ?? short;
}

/**
 * - `range`: a readable date or range.
 * - `invalid`: date words that don't name a real date (dropped, no error).
 * - `past`: a full date before today.
 */
type DateHit = { kind: "range"; range: SearchRange } | { kind: "invalid" } | { kind: "past" };

/** Reads one date expression at `tokens[i]`, or returns `null` when there isn't one. */
function readDate(tokens: readonly string[], i: number, today: CalendarDate): { hit: DateHit; length: number } | null {
  const word = tokens[i];
  const next = tokens[i + 1];
  const single = (day: CalendarDate): DateHit => ({ kind: "range", range: { startDate: day, endDate: day } });

  if (word === "today") return { hit: single(today), length: 1 };
  if (word === "tomorrow") return { hit: single(addDays(today, 1)), length: 1 };

  const thisWeekday = (index: number) => addDays(today, (index - weekdayOf(today) + 7) % 7);
  const weekend = (offset: number): DateHit => {
    const saturday = addDays(thisWeekday(6), offset);
    return { kind: "range", range: { startDate: saturday, endDate: addDays(saturday, 1) } };
  };

  if (word === "this" || word === "on" || word === "next") {
    const offset = word === "next" ? 7 : 0;
    if (next === "weekend") return { hit: weekend(offset), length: 2 };
    const index = weekdayIndex(next);
    if (index >= 0) return { hit: single(addDays(thisWeekday(index), offset)), length: 2 };
    return null;
  }
  if (word === "weekend") return { hit: weekend(0), length: 1 };
  const index = weekdayIndex(word);
  if (index >= 0) return { hit: single(thisWeekday(index)), length: 1 };

  if (word && ISO_DATE.test(word)) {
    if (!isCalendarDate(word)) return { hit: { kind: "invalid" }, length: 1 };
    return { hit: word < today ? { kind: "past" } : single(word), length: 1 };
  }

  const month = monthNumber(word);
  if (month > 0 && next && /^\d{1,2}$/.test(next)) {
    const year = Number(today.slice(0, 4));
    const monthDay = `${String(month).padStart(2, "0")}-${next.padStart(2, "0")}`;
    const candidate = `${year}-${monthDay}`;
    if (!isCalendarDate(candidate)) return { hit: { kind: "invalid" }, length: 2 };
    if (candidate >= today) return { hit: single(candidate), length: 2 };
    const nextYear = `${year + 1}-${monthDay}`;
    return { hit: isCalendarDate(nextYear) ? single(nextYear) : { kind: "invalid" }, length: 2 };
  }
  return null;
}

/** Lowercase words, with punctuation removed (hyphens inside dates are kept). */
function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/\s+/)
    .map((token) => (ISO_DATE.test(token.replace(/[^\d-]/g, "")) ? token.replace(/[^\d-]/g, "") : token))
    .flatMap((token) => (ISO_DATE.test(token) ? [token] : token.split(/[^a-z0-9]+/)))
    .filter((token) => token !== "");
}

export function parseSearchQuery(text: string, today: CalendarDate): ParsedSearchQuery {
  const tokens = tokenize(text);
  const terms: string[] = [];
  let range: SearchRange | null = null;
  let dateError: QueryDateError | null = null;
  let found = false;

  for (let i = 0; i < tokens.length;) {
    const start = readDate(tokens, i, today);
    if (!start) {
      terms.push(tokens[i] as string);
      i += 1;
      continue;
    }
    i += start.length;

    // "X to Y": a second date after a joining word.
    let end: { hit: DateHit; length: number } | null = null;
    const joiner = tokens[i];
    if (joiner === "to" || joiner === "until" || joiner === "-") {
      end = readDate(tokens, i + 1, today);
      if (end) i += 1 + end.length;
    }

    if (found) continue;
    found = true;
    const hits = end ? [start.hit, end.hit] : [start.hit];
    if (hits.some((hit) => hit.kind === "past")) {
      dateError = "past";
    } else if (start.hit.kind === "range" && (!end || end.hit.kind === "range")) {
      const from = start.hit.range.startDate;
      const to = end && end.hit.kind === "range" ? end.hit.range.endDate : start.hit.range.endDate;
      if (to < from) {
        dateError = "end_before_start";
      } else {
        range = { startDate: from, endDate: to };
      }
    }
  }

  return { terms: terms.filter((term) => !STOP_WORDS.has(term)), range, dateError };
}
