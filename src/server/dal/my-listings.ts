import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { ItemStatus, ModerationAction } from "@/generated/prisma/enums";
import { toReviewReason, type ReviewReasonCode } from "@/lib/items/review-reasons";
import type { AuthenticatedUser } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";

/** The Prisma delegates "My listings" uses. */
type MyListingsDb = Pick<PrismaClient, "item">;

/** One of the lender's own listings, as shown on "My listings". */
export type MyListing = {
  id: string;
  title: string;
  state: "awaiting_review" | "live" | "not_approved" | "removed";
  submittedAt: Date | null;
  reviewReason: ReviewReasonCode | null;
  reviewNote: string | null;
  /** For a "removed" listing: the admin's moderation reason code and note (US-8). */
  removalReason: string | null;
  removalNote: string | null;
};

/** The statuses "My listings" shows. DRAFT isn't submitted yet. */
const SHOWN_STATUSES = [ItemStatus.PENDING_REVIEW, ItemStatus.PUBLISHED, ItemStatus.ARCHIVED];

/** How a status reads to the lender, or null for one the page doesn't show. */
function stateFor(status: ItemStatus): MyListing["state"] | null {
  switch (status) {
    case ItemStatus.PENDING_REVIEW:
      return "awaiting_review";
    case ItemStatus.PUBLISHED:
      return "live";
    case ItemStatus.ARCHIVED:
      return "not_approved";
    default:
      return null;
  }
}

/**
 * Lists `user`'s own submitted listings in a community: awaiting review,
 * live, not approved (rejected at review), or removed (by an admin after a report). Returns [] when `user` isn't a member.
 *
 * - Scoped in the query: `ownerId` is the session user, the item is in
 *   `communityId`, and that community has a membership for `user.id`. Other
 *   members' listings and the user's listings elsewhere never match.
 * - Drafts are left out; they haven't been submitted.
 * - Newest submission first; listings with no `submittedAt` come last, then
 *   by creation time.
 */
export async function listMyListings(
  user: AuthenticatedUser,
  communityId: string,
  getClient: () => MyListingsDb = getDb,
): Promise<MyListing[]> {
  const rows = await getClient().item.findMany({
    where: {
      ownerId: user.id,
      communityId,
      status: { in: SHOWN_STATUSES },
      community: { memberships: { some: { userId: user.id } } },
    },
    orderBy: [{ submittedAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
    select: {
      id: true,
      title: true,
      status: true,
      submittedAt: true,
      reviewReason: true,
      reviewNote: true,
      // A moderation removal (US-8), from the append-only decision record. An
      // initial rejection has none, so the two stay distinguishable.
      moderationDecisions: {
        where: { decision: ModerationAction.REMOVE },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { reason: true, note: true },
      },
    },
  });

  return rows.flatMap((row) => {
    const baseState = stateFor(row.status);
    const removal = row.status === ItemStatus.ARCHIVED ? row.moderationDecisions[0] : undefined;
    const state = removal ? "removed" : baseState;
    return state
      ? [
          {
            id: row.id,
            title: row.title,
            state,
            submittedAt: row.submittedAt,
            reviewReason: toReviewReason(row.reviewReason),
            reviewNote: row.reviewNote,
            removalReason: removal?.reason ?? null,
            removalNote: removal?.note ?? null,
          },
        ]
      : [];
  });
}
