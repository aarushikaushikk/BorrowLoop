import "server-only";
import type { RankedMatch } from "@/server/domain/search/rank";
import type { SearchRange } from "@/server/domain/search/types";

// US-4 AC2 (#10): the one-line reason shown with each match, built from what
// matched. Plain text.
//
// RED stub: types and signatures only. The behavior arrives in the GREEN step.

/** Reasons are cut to this many characters, ending in "…". */
export const REASON_MAX = 140;

export function buildReason(match: RankedMatch, range: SearchRange | null): string {
  void match;
  void range;
  throw new Error("not implemented");
}
