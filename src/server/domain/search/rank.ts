import "server-only";
import type { ExpandedTerms } from "@/server/domain/search/expand-terms";
import type { SearchCandidate } from "@/server/domain/search/types";

// US-4 AC1 (#10): orders the candidates the database returned.
//
// RED stub: types and signatures only. The behavior arrives in the GREEN step.

/** At most this many results are shown. */
export const MAX_RESULTS = 20;

/** Where the best hit was: title beats description beats category. */
export type MatchField = "title" | "description" | "category";

export type RankedMatch = {
  item: SearchCandidate;
  matchedOn: MatchField;
  /** The search word that hit (for a category hit, the category's enum value). */
  matchedWord: string;
  /** The phrase that added `matchedWord`, when a synonym did. */
  via: string | null;
};

export function rankMatches(items: readonly SearchCandidate[], expanded: ExpandedTerms): RankedMatch[] {
  void items;
  void expanded;
  throw new Error("not implemented");
}
