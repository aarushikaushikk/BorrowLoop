import "server-only";
import type { ItemCategory } from "@/generated/prisma/enums";
import { SYNONYMS } from "@/server/domain/search/synonyms";

// US-4 AC1 (#10): widens the parsed terms with the synonym table.

export type ExpandedTerms = {
  /** The original terms first, then the synonym words, without duplicates. */
  searchWords: string[];
  /** Categories from matched synonym entries, without duplicates. */
  categories: ItemCategory[];
  /** For each word or category added by a synonym, the phrase that added it (for the reason line). */
  via: Map<string, string>;
};

/** Whether `phrase`'s words appear next to each other, in order, in `terms`. */
function containsPhrase(terms: readonly string[], phrase: string): boolean {
  const words = phrase.split(" ");
  for (let start = 0; start + words.length <= terms.length; start += 1) {
    if (words.every((word, offset) => terms[start + offset] === word)) return true;
  }
  return false;
}

/**
 * Adds the words and categories of every synonym entry whose phrase appears in
 * `terms`. Longer phrases are tried first, so the more specific entry names
 * a shared word in `via`.
 */
export function expandTerms(terms: readonly string[]): ExpandedTerms {
  const searchWords = [...new Set(terms)];
  const categories: ItemCategory[] = [];
  const via = new Map<string, string>();

  const entries = [...SYNONYMS].sort((a, b) => b.phrase.split(" ").length - a.phrase.split(" ").length);
  for (const entry of entries) {
    if (!containsPhrase(terms, entry.phrase)) continue;
    for (const word of entry.words) {
      if (searchWords.includes(word)) continue;
      searchWords.push(word);
      via.set(word, entry.phrase);
    }
    for (const category of entry.categories) {
      if (categories.includes(category)) continue;
      categories.push(category);
      via.set(category, entry.phrase);
    }
  }
  return { searchWords, categories, via };
}
