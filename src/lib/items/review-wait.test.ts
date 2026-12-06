import { describe, expect, it } from "vitest";
import { formatHours, hoursWaiting, isOverReviewTarget, REVIEW_TARGET_MS } from "./review-wait";

// US-2 admin queue (AC5): how long a listing has waited for review. "Over 24h"
// means now − submittedAt > 24h, so exactly 24h00m00s is not over.

const SUBMITTED = new Date("2026-12-06T10:00:00.000Z");

/** SUBMITTED plus the given hours, minutes, seconds and milliseconds. */
function after(hours: number, minutes = 0, seconds = 0, ms = 0): Date {
  return new Date(SUBMITTED.getTime() + ((hours * 60 + minutes) * 60 + seconds) * 1000 + ms);
}

describe("REVIEW_TARGET_MS", () => {
  it("is 24 hours", () => {
    expect(REVIEW_TARGET_MS).toBe(24 * 60 * 60 * 1000);
  });
});

describe("isOverReviewTarget", () => {
  it.each<[string, boolean, Date]>([
    ["just submitted", false, after(0)],
    ["23h59m", false, after(23, 59)],
    ["exactly 24h00m00s", false, after(24)],
    ["24h00m00s and 1 ms", true, after(24, 0, 0, 1)],
    ["24h00m01s", true, after(24, 0, 1)],
    ["3 days", true, after(72)],
    ["a submittedAt in the future", false, after(-1)],
  ])("%s → %s", (_label, expected, now) => {
    expect(isOverReviewTarget(SUBMITTED, now)).toBe(expected);
  });
});

describe("hoursWaiting", () => {
  it.each<[string, number, Date]>([
    ["just submitted", 0, after(0)],
    ["59 minutes", 0, after(0, 59)],
    ["exactly 1 hour", 1, after(1)],
    ["26h30m (floored)", 26, after(26, 30)],
    ["a submittedAt in the future (never negative)", 0, after(-5)],
  ])("%s → %i", (_label, expected, now) => {
    expect(hoursWaiting(SUBMITTED, now)).toBe(expected);
  });
});

describe("formatHours", () => {
  it.each<[number, string]>([
    [0, "less than an hour"],
    [1, "1 hour"],
    [2, "2 hours"],
    [26, "26 hours"],
  ])("%i → %s", (hours, expected) => {
    expect(formatHours(hours)).toBe(expected);
  });
});
