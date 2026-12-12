import "server-only";
import type { ExpandedTerms } from "@/server/domain/search/expand-terms";
import type { SearchCandidate } from "@/server/domain/search/types";

// US-4 AC1 (#10): orders the candidates the database returned.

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

const FIELD_SCORE: Record<MatchField, number> = { title: 3, description: 2, category: 1 };

/** The best hit for one item, or `null`. Within a field, the earliest search word wins. */
function bestHit(item: SearchCandidate, expanded: ExpandedTerms): Omit<RankedMatch, "item"> | null {
  const title = item.title.toLowerCase();
  const description = item.description.toLowerCase();
  const hit = (matchedOn: MatchField, matchedWord: string) => ({
    matchedOn,
    matchedWord,
    via: expanded.via.get(matchedWord) ?? null,
  });

  const inTitle = expanded.searchWords.find((word) => title.includes(word));
  if (inTitle) return hit("title", inTitle);
  const inDescription = expanded.searchWords.find((word) => description.includes(word));
  if (inDescription) return hit("description", inDescription);
  if (expanded.categories.includes(item.category)) return hit("category", item.category);
  return null;
}

/**
 * Keeps the candidates that hit a search word or category, best field first,
 * then newest, then by id, at most `MAX_RESULTS`.
 */
export function rankMatches(items: readonly SearchCandidate[], expanded: ExpandedTerms): RankedMatch[] {
  return items
    .flatMap((item) => {
      const hit = bestHit(item, expanded);
      return hit ? [{ item, ...hit }] : [];
    })
    .sort(
      (a, b) =>
        FIELD_SCORE[b.matchedOn] - FIELD_SCORE[a.matchedOn] ||
        b.item.createdAt.getTime() - a.item.createdAt.getTime() ||
        (a.item.id < b.item.id ? -1 : a.item.id > b.item.id ? 1 : 0),
    )
    .slice(0, MAX_RESULTS);
}
