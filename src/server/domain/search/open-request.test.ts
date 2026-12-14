import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { OPEN_REQUEST_DAYS_WITHOUT_DATES, computeExpiresAt } from "./open-request";

// US-4 AC3 (#10), team decision 2026-12-12: an open request expires the day
// after its end date, or 14 days after posting when it has no dates.

const POSTED = new Date("2026-12-14T15:30:00.000Z");

describe("computeExpiresAt", () => {
  it("expires at UTC midnight starting the day after the end date", () => {
    expect(computeExpiresAt(POSTED, "2026-12-20")).toStrictEqual(new Date("2026-12-21T00:00:00.000Z"));
  });

  it("rolls over a month and a year", () => {
    expect(computeExpiresAt(POSTED, "2026-12-31")).toStrictEqual(new Date("2027-01-01T00:00:00.000Z"));
  });

  it("expires 14 days after posting when there are no dates", () => {
    expect(OPEN_REQUEST_DAYS_WITHOUT_DATES).toBe(14);
    expect(computeExpiresAt(POSTED, null)).toStrictEqual(new Date("2026-12-28T15:30:00.000Z"));
  });

  it("throws a RangeError for an end date that isn't a calendar date", () => {
    expect(() => computeExpiresAt(POSTED, "2026-02-30")).toThrow(RangeError);
  });
});
