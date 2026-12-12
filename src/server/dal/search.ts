import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import type { ItemCategory } from "@/generated/prisma/enums";
import type { AuthenticatedUser } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import type { DayRange } from "@/server/domain/booking";
import type { SearchCandidate } from "@/server/domain/search/types";

// US-4 AC1 (#10): the database half of plain-words search.
//
// RED stub: types and signatures only. The behavior arrives in the GREEN step.

/** The Prisma delegate search uses. */
export type SearchDb = Pick<PrismaClient, "item">;

/** At most this many candidates are read before ranking. */
export const SEARCH_CANDIDATE_LIMIT = 50;

export type SearchItemsInput = {
  communityId: string;
  words: readonly string[];
  categories: readonly ItemCategory[];
  /** When set, only items free on every day of it. */
  range: DayRange | null;
};

/**
 * Candidate listings for `user` in `communityId`: PUBLISHED, not owned by
 * `user`, in a community `user` belongs to, matching a word or category, and
 * free for `range`. Scoped in the query itself.
 */
export async function searchItems(
  user: AuthenticatedUser,
  input: SearchItemsInput,
  getClient: () => SearchDb = getDb,
): Promise<SearchCandidate[]> {
  void user;
  void input;
  void getClient;
  throw new Error("not implemented");
}
