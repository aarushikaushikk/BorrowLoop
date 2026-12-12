import "server-only";
import type { ItemCategory } from "@/generated/prisma/enums";

// US-4 AC1 (#10): a small, hand-written table from what people need to do to
// the items that do it. No AI. Phrases of several words are matched before
// single words. Keep it short and documented; extend it as needs come up.
//
// RED stub: the table's shape only. Entries arrive in the GREEN step.

export type SynonymEntry = {
  /** Lowercase words, as they appear in the parsed terms ("hang shelves"). */
  phrase: string;
  /** Item words to search titles and descriptions for. */
  words: readonly string[];
  /** Categories whose items also match. */
  categories: readonly ItemCategory[];
};

export const SYNONYMS: readonly SynonymEntry[] = [];
