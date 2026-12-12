import "server-only";
import { formatDateRange } from "@/lib/dates/calendar-date";
import { ITEM_CATEGORY_LABELS } from "@/lib/items/labels";
import type { RankedMatch } from "@/server/domain/search/rank";
import type { SearchRange } from "@/server/domain/search/types";

// US-4 AC2 (#10): the one-line reason shown with each match, built from what
// matched. Plain text; React escapes it when it's rendered.

/** Reasons are cut to this many characters, ending in "…". */
export const REASON_MAX = 140;

/**
 * For example `Title matches "drill" (for "hang shelves") · Free Dec 19, 2026`.
 * The dates are added only when the search asked for some, because only then
 * were the results filtered to items free on them.
 */
export function buildReason(match: RankedMatch, range: SearchRange | null): string {
  const what = {
    title: `Title matches "${match.matchedWord}"`,
    description: `Description mentions "${match.matchedWord}"`,
    category: `In ${ITEM_CATEGORY_LABELS[match.item.category]}`,
  }[match.matchedOn];
  const why = match.via ? ` (for "${match.via}")` : "";
  const when = range ? ` · Free ${formatDateRange(range.startDate, range.endDate)}` : "";

  const reason = `${what}${why}${when}`;
  return reason.length > REASON_MAX ? `${reason.slice(0, REASON_MAX - 1)}…` : reason;
}
