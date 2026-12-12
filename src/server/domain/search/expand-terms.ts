import "server-only";
import type { ItemCategory } from "@/generated/prisma/enums";

// US-4 AC1 (#10): widens the parsed terms with the synonym table.
//
// RED stub: types and signatures only. The behavior arrives in the GREEN step.

export type ExpandedTerms = {
  /** The original terms first, then the synonym words, without duplicates. */
  searchWords: string[];
  /** Categories from matched synonym entries, without duplicates. */
  categories: ItemCategory[];
  /** For each word or category added by a synonym, the phrase that added it (for the reason line). */
  via: Map<string, string>;
};

export function expandTerms(terms: readonly string[]): ExpandedTerms {
  void terms;
  throw new Error("not implemented");
}
