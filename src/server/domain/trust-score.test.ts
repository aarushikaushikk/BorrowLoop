import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { LoanState } from "@/server/domain/loan-lifecycle";
import {
  canRateLoanState,
  MIN_RATINGS_FOR_TRUST_SCORE,
  RATING_SCORES,
  toTrustScore,
} from "@/server/domain/trust-score";

// US-7 (#20) AC2: a user's trust score is the average of their ratings, shown
// once they have at least 3. AC1: rating is allowed only after Returned.

describe("rating scale", () => {
  it("is the whole numbers 1 to 5", () => {
    expect(RATING_SCORES).toEqual([1, 2, 3, 4, 5]);
  });

  it("needs at least 3 ratings before showing a score", () => {
    expect(MIN_RATINGS_FOR_TRUST_SCORE).toBe(3);
  });
});

describe("toTrustScore", () => {
  it("has no score with no ratings", () => {
    expect(toTrustScore({ count: 0, average: null })).toEqual({ kind: "not_enough", count: 0 });
  });

  it.each([1, 2])("hides the average with only %i rating(s)", (count) => {
    expect(toTrustScore({ count, average: 5 })).toEqual({ kind: "not_enough", count });
  });

  it("shows the average at exactly 3 ratings", () => {
    expect(toTrustScore({ count: 3, average: 4 })).toEqual({ kind: "score", average: 4, count: 3 });
  });

  it.each<[number, number]>([
    [13 / 3, 4.3], // 4, 4, 5
    [14 / 3, 4.7], // 4, 5, 5
    [5, 5],
    [1, 1],
    [2.5, 2.5],
  ])("rounds an average of %d to one decimal place (%d)", (average, expected) => {
    expect(toTrustScore({ count: 7, average })).toEqual({ kind: "score", average: expected, count: 7 });
  });

  it("treats a missing average as not enough, whatever the count", () => {
    expect(toTrustScore({ count: 4, average: null })).toEqual({ kind: "not_enough", count: 4 });
  });
});

describe("canRateLoanState", () => {
  it.each<[LoanState, boolean]>([
    ["REQUESTED", false],
    ["APPROVED", false],
    ["PICKED_UP", false],
    ["RETURNED", true],
    ["DECLINED", false],
    ["CANCELLED", false],
  ])("for %s is %s", (state, expected) => {
    expect(canRateLoanState(state)).toBe(expected);
  });
});
