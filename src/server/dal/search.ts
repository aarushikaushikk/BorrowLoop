import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { ItemStatus, type ItemCategory } from "@/generated/prisma/enums";
import type { AuthenticatedUser } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { RESERVING_LOAN_STATUSES } from "@/server/dal/loans";
import { assertValidDayRange, type DayRange } from "@/server/domain/booking";
import type { SearchCandidate } from "@/server/domain/search/types";

// US-4 AC1 (#10): the database half of plain-words search. Ranking and the
// reason line are pure domain code (src/server/domain/search/).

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
 * Candidate listings for `user` in `communityId`, scoped in the query itself:
 * - the item is in `communityId`, and that community has a membership for
 *   `user.id` (from the session), so a non-member, or another community's
 *   ID, matches nothing;
 * - PUBLISHED only, and never `user`'s own items (they can't borrow them);
 * - a title or description contains a word (case-insensitive), or the item
 *   is in one of `categories`;
 * - with a range: no reserving loan (approved, picked up, legacy overdue) and
 *   no blocked range touches it. The same rule as loan requests (US-3, US-5).
 *
 * Only fields members may already see are selected: never the owner or an email.
 * Without any word or category nothing is queried. Throws a RangeError for an
 * invalid range, before any query.
 */
export async function searchItems(
  user: AuthenticatedUser,
  input: SearchItemsInput,
  getClient: () => SearchDb = getDb,
): Promise<SearchCandidate[]> {
  if (input.range) {
    assertValidDayRange(input.range);
  }
  if (input.words.length === 0 && input.categories.length === 0) {
    return [];
  }

  const matches = [
    ...input.words.flatMap((word) => [
      { title: { contains: word, mode: "insensitive" as const } },
      { description: { contains: word, mode: "insensitive" as const } },
    ]),
    ...(input.categories.length > 0 ? [{ category: { in: [...input.categories] } }] : []),
  ];
  const touching = input.range
    ? { startDate: { lte: input.range.endDate }, endDate: { gte: input.range.startDate } }
    : null;

  return getClient().item.findMany({
    where: {
      communityId: input.communityId,
      community: { memberships: { some: { userId: user.id } } },
      status: ItemStatus.PUBLISHED,
      ownerId: { not: user.id },
      OR: matches,
      ...(touching
        ? {
            loans: { none: { status: { in: [...RESERVING_LOAN_STATUSES] }, ...touching } },
            availability: { none: touching },
          }
        : {}),
    },
    select: { id: true, title: true, description: true, category: true, condition: true, createdAt: true },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    take: SEARCH_CANDIDATE_LIMIT,
  });
}
