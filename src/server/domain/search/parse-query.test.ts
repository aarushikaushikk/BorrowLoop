import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { parseSearchQuery } from "./parse-query";

// US-4 AC1 (#10): plain words → search terms and dates. "Today" is passed in,
// so nothing depends on the clock. 2026-12-14 is a Monday.
const MONDAY = "2026-12-14";

describe("parseSearchQuery: terms", () => {
  it("keeps the meaningful words of the issue's example and drops the date words", () => {
    const parsed = parseSearchQuery("something to hang shelves this Saturday", MONDAY);

    expect(parsed.terms).toStrictEqual(["hang", "shelves"]);
  });

  it("lowercases, strips punctuation and drops stop words", () => {
    const parsed = parseSearchQuery("I need a DRILL, please!", MONDAY);

    expect(parsed.terms).toStrictEqual(["drill"]);
  });

  it("returns no terms for text made only of stop words", () => {
    expect(parseSearchQuery("something for me", MONDAY).terms).toStrictEqual([]);
  });

  it("has no range and no date error when the text names no date", () => {
    const parsed = parseSearchQuery("tent", MONDAY);

    expect(parsed.range).toBeNull();
    expect(parsed.dateError).toBeNull();
  });
});

describe("parseSearchQuery: dates", () => {
  it.each([
    ["this Saturday", { startDate: "2026-12-19", endDate: "2026-12-19" }],
    ["on Saturday", { startDate: "2026-12-19", endDate: "2026-12-19" }],
    ["next Saturday", { startDate: "2026-12-26", endDate: "2026-12-26" }],
    ["this weekend", { startDate: "2026-12-19", endDate: "2026-12-20" }],
    ["today", { startDate: MONDAY, endDate: MONDAY }],
    ["tomorrow", { startDate: "2026-12-15", endDate: "2026-12-15" }],
    ["2026-12-22", { startDate: "2026-12-22", endDate: "2026-12-22" }],
    ["Dec 20", { startDate: "2026-12-20", endDate: "2026-12-20" }],
    ["December 20", { startDate: "2026-12-20", endDate: "2026-12-20" }],
    ["from Dec 20 to Dec 22", { startDate: "2026-12-20", endDate: "2026-12-22" }],
  ])("reads %j as %j", (words, range) => {
    const parsed = parseSearchQuery(`drill ${words}`, MONDAY);

    expect(parsed.range).toStrictEqual(range);
    expect(parsed.dateError).toBeNull();
    expect(parsed.terms).toStrictEqual(["drill"]);
  });

  it("treats today's weekday as 'this' weekday", () => {
    expect(parseSearchQuery("drill this Monday", MONDAY).range).toStrictEqual({
      startDate: MONDAY,
      endDate: MONDAY,
    });
  });

  it("reads a month and day already past this year as next year's", () => {
    expect(parseSearchQuery("drill Jan 5", MONDAY).range).toStrictEqual({
      startDate: "2027-01-05",
      endDate: "2027-01-05",
    });
  });

  it("rejects a full date in the past", () => {
    const parsed = parseSearchQuery("drill 2026-12-01", MONDAY);

    expect(parsed.range).toBeNull();
    expect(parsed.dateError).toBe("past");
  });

  it("rejects a range whose end is before its start", () => {
    const parsed = parseSearchQuery("drill from 2026-12-22 to 2026-12-20", MONDAY);

    expect(parsed.range).toBeNull();
    expect(parsed.dateError).toBe("end_before_start");
  });

  it("ignores a date that doesn't exist and keeps it out of the terms", () => {
    const parsed = parseSearchQuery("drill 2027-02-30", MONDAY);

    expect(parsed.range).toBeNull();
    expect(parsed.terms).toStrictEqual(["drill"]);
  });
});
