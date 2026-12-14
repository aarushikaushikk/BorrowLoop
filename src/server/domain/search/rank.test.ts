import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { ExpandedTerms } from "./expand-terms";
import { MAX_RESULTS, rankMatches } from "./rank";
import type { SearchCandidate } from "./types";

// US-4 AC1 (#10): ordering the candidates the database returned.

function candidate(overrides: Partial<SearchCandidate> = {}): SearchCandidate {
  return {
    id: "item-1",
    title: "Cordless drill",
    description: "18V with two batteries",
    category: "TOOLS",
    condition: "GOOD",
    createdAt: new Date("2026-12-01T10:00:00Z"),
    ...overrides,
  };
}

const HANG_SHELVES: ExpandedTerms = {
  searchWords: ["hang", "shelves", "drill", "stud finder", "level"],
  categories: ["TOOLS"],
  via: new Map([
    ["drill", "hang shelves"],
    ["stud finder", "hang shelves"],
    ["level", "hang shelves"],
    ["TOOLS", "hang shelves"],
  ]),
};

const DRILL: ExpandedTerms = { searchWords: ["drill"], categories: [], via: new Map() };

describe("rankMatches", () => {
  it("puts a title hit before a description hit before a category-only hit", () => {
    const byCategory = candidate({ id: "cat", title: "Hammer", description: "Claw hammer" });
    const byDescription = candidate({ id: "desc", title: "Toolbox", description: "Includes a small level" });
    const byTitle = candidate({ id: "title", title: "Stud finder", description: "Battery powered" });

    const ranked = rankMatches([byCategory, byDescription, byTitle], HANG_SHELVES);

    expect(ranked.map((match) => [match.item.id, match.matchedOn])).toStrictEqual([
      ["title", "title"],
      ["desc", "description"],
      ["cat", "category"],
    ]);
  });

  it("matches case-insensitively and says which word hit, and through which phrase", () => {
    const [match] = rankMatches([candidate({ title: "CORDLESS DRILL" })], HANG_SHELVES);

    expect(match).toMatchObject({ matchedOn: "title", matchedWord: "drill", via: "hang shelves" });
  });

  it("has no phrase for a word the user typed", () => {
    const [match] = rankMatches([candidate()], DRILL);

    expect(match).toMatchObject({ matchedWord: "drill", via: null });
  });

  it("names the category and its phrase for a category-only hit", () => {
    const [match] = rankMatches([candidate({ title: "Hammer", description: "Claw hammer" })], HANG_SHELVES);

    expect(match).toMatchObject({ matchedOn: "category", matchedWord: "TOOLS", via: "hang shelves" });
  });

  it("drops candidates that match nothing", () => {
    const tent = candidate({ id: "tent", title: "Tent", description: "Two person", category: "OUTDOOR" });

    expect(rankMatches([tent], DRILL)).toStrictEqual([]);
  });

  it("orders equal hits newest first, then by id", () => {
    const older = candidate({ id: "b", createdAt: new Date("2026-12-01T10:00:00Z") });
    const newer = candidate({ id: "c", createdAt: new Date("2026-12-05T10:00:00Z") });
    const sameTimeAsOlder = candidate({ id: "a", createdAt: new Date("2026-12-01T10:00:00Z") });

    const ranked = rankMatches([older, newer, sameTimeAsOlder], DRILL);

    expect(ranked.map((match) => match.item.id)).toStrictEqual(["c", "a", "b"]);
  });

  it(`returns at most MAX_RESULTS (${MAX_RESULTS})`, () => {
    const many = Array.from({ length: 30 }, (_, index) => candidate({ id: `item-${index}` }));

    expect(MAX_RESULTS).toBe(20);
    expect(rankMatches(many, DRILL)).toHaveLength(20);
  });
});
