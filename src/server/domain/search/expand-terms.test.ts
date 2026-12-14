import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { expandTerms } from "./expand-terms";
import { SYNONYMS } from "./synonyms";

// US-4 AC1 (#10): "hang shelves" finds drills and stud finders through the
// hand-written synonym table. No AI.

describe("SYNONYMS", () => {
  it("covers the issue's example and a few common needs", () => {
    const phrases = SYNONYMS.map((entry) => entry.phrase);

    expect(phrases).toEqual(expect.arrayContaining(["hang shelves", "camping", "party"]));
  });

  it("uses lowercase phrases and words only, so they match parsed terms", () => {
    for (const entry of SYNONYMS) {
      expect(entry.phrase).toBe(entry.phrase.toLowerCase());
      for (const word of entry.words) expect(word).toBe(word.toLowerCase());
    }
  });
});

describe("expandTerms", () => {
  it("adds drill, stud finder and level for 'hang shelves', with the Tools category", () => {
    const expanded = expandTerms(["hang", "shelves"]);

    expect(expanded.searchWords).toEqual(expect.arrayContaining(["drill", "stud finder", "level"]));
    expect(expanded.categories).toContain("TOOLS");
  });

  it("records which phrase added each word", () => {
    const expanded = expandTerms(["hang", "shelves"]);

    expect(expanded.via.get("drill")).toBe("hang shelves");
    expect(expanded.via.get("stud finder")).toBe("hang shelves");
    expect(expanded.via.get("TOOLS")).toBe("hang shelves");
  });

  it("keeps the original terms first", () => {
    const expanded = expandTerms(["hang", "shelves"]);

    expect(expanded.searchWords.slice(0, 2)).toStrictEqual(["hang", "shelves"]);
    expect(expanded.via.has("hang")).toBe(false);
  });

  it("matches a single-word entry", () => {
    const expanded = expandTerms(["camping"]);

    expect(expanded.searchWords).toEqual(expect.arrayContaining(["camping", "tent"]));
    expect(expanded.categories).toContain("OUTDOOR");
    expect(expanded.via.get("tent")).toBe("camping");
  });

  it("only matches a phrase when its words are next to each other", () => {
    const expanded = expandTerms(["shelves", "hang"]);

    expect(expanded.searchWords).toStrictEqual(["shelves", "hang"]);
    expect(expanded.categories).toStrictEqual([]);
  });

  it("leaves a plain word alone, with no categories", () => {
    expect(expandTerms(["drill"])).toStrictEqual({ searchWords: ["drill"], categories: [], via: new Map() });
  });

  it("doesn't list a word twice when the user typed it and a synonym adds it", () => {
    const expanded = expandTerms(["drill", "hang", "shelves"]);

    expect(expanded.searchWords.filter((word) => word === "drill")).toHaveLength(1);
    expect(expanded.via.has("drill")).toBe(false);
  });

  it("returns nothing for no terms", () => {
    expect(expandTerms([])).toStrictEqual({ searchWords: [], categories: [], via: new Map() });
  });
});
