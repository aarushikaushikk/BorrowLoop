import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { RankedMatch } from "./rank";
import { REASON_MAX, buildReason } from "./reason";

// US-4 AC2 (#10): a one-line reason per match, built from what matched.

function match(overrides: Partial<RankedMatch> = {}): RankedMatch {
  return {
    item: {
      id: "item-1",
      title: "Cordless drill",
      description: "18V with two batteries",
      category: "TOOLS",
      condition: "GOOD",
      createdAt: new Date("2026-12-01T10:00:00Z"),
    },
    matchedOn: "title",
    matchedWord: "drill",
    via: null,
    ...overrides,
  };
}

const SATURDAY = { startDate: "2026-12-19", endDate: "2026-12-19" };

describe("buildReason", () => {
  it("names the word that matched the title", () => {
    expect(buildReason(match(), null)).toBe('Title matches "drill"');
  });

  it("says which of the user's words led to a synonym", () => {
    expect(buildReason(match({ via: "hang shelves" }), null)).toBe('Title matches "drill" (for "hang shelves")');
  });

  it("names a description hit", () => {
    expect(buildReason(match({ matchedOn: "description", matchedWord: "level" }), null)).toBe(
      'Description mentions "level"',
    );
  });

  it("names the category by its label for a category hit", () => {
    expect(buildReason(match({ matchedOn: "category", matchedWord: "TOOLS", via: "hang shelves" }), null)).toBe(
      'In Tools (for "hang shelves")',
    );
  });

  it("adds the requested dates when the item is free then", () => {
    expect(buildReason(match({ via: "hang shelves" }), SATURDAY)).toBe(
      'Title matches "drill" (for "hang shelves") · Free Dec 19, 2026',
    );
  });

  it("formats a range of several days", () => {
    expect(buildReason(match(), { startDate: "2026-12-19", endDate: "2026-12-20" })).toBe(
      'Title matches "drill" · Free Dec 19 – Dec 20, 2026',
    );
  });

  it(`cuts the reason to REASON_MAX (${REASON_MAX}) characters, ending in "…"`, () => {
    const reason = buildReason(match({ matchedWord: "x".repeat(200) }), SATURDAY);

    expect(REASON_MAX).toBe(140);
    expect(reason).toHaveLength(140);
    expect(reason.endsWith("…")).toBe(true);
  });
});
