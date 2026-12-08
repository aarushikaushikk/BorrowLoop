import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import {
  CommunityRole,
  ItemStatus,
  NotificationType,
  type ItemCategory,
  type ItemCondition,
} from "@/generated/prisma/enums";
import type { ReviewDecision } from "@/lib/items/review-reasons";
import type { AuthenticatedUser } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { prismaNotifier, type Notifier } from "@/server/notifications/notifier";

/** The Prisma delegates the review queue uses. */
type ReviewDb = Pick<PrismaClient, "item" | "$transaction">;

/** A listing awaiting review, as shown to a community admin. No owner email. */
export type PendingListing = {
  id: string;
  title: string;
  description: string;
  category: ItemCategory;
  condition: ItemCondition;
  submittedAt: Date;
  ownerName: string | null;
  isOwn: boolean;
  photo: { url: string } | null;
};

/** Items in `communityId` that `user` may review: those in a community where they're an admin. */
function adminScope(user: AuthenticatedUser, communityId: string) {
  return {
    communityId,
    status: ItemStatus.PENDING_REVIEW,
    community: { memberships: { some: { userId: user.id, role: CommunityRole.ADMIN } } },
  };
}

/**
 * Lists the community's listings awaiting review, oldest first, for an admin
 * of that community. Returns [] when `user` isn't an admin there.
 *
 * - Scoped in the query: the community must have an ADMIN membership for
 *   `user.id` (from the session), so a non-admin, or an admin of another
 *   community, simply matches nothing.
 * - Ordered by `submittedAt`, then `id`, so the order is stable. A listing
 *   with no `submittedAt` predates the column, so it has waited longest and
 *   comes first.
 * - Selects the owner's name only, never the email, and the cover photo
 *   (position 0), or `null` when there is none.
 * - `submittedAt` falls back to `updatedAt` if it's ever missing, the same
 *   rule the migration's backfill used, so such a listing still shows.
 */
export async function listPendingListings(
  user: AuthenticatedUser,
  communityId: string,
  getClient: () => ReviewDb = getDb,
): Promise<PendingListing[]> {
  const rows = await getClient().item.findMany({
    where: adminScope(user, communityId),
    orderBy: [{ submittedAt: { sort: "asc", nulls: "first" } }, { id: "asc" }],
    select: {
      id: true,
      title: true,
      description: true,
      category: true,
      condition: true,
      submittedAt: true,
      updatedAt: true,
      ownerId: true,
      owner: { select: { name: true } },
      photos: { where: { position: 0 }, take: 1, select: { url: true } },
    },
  });

  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    description: row.description,
    category: row.category,
    condition: row.condition,
    submittedAt: row.submittedAt ?? row.updatedAt,
    ownerName: row.owner.name,
    isOwn: row.ownerId === user.id,
    photo: row.photos[0] ?? null,
  }));
}

/**
 * Records an admin's decision on a listing awaiting review. Returns
 * "not_found" when nothing matches.
 *
 * - One conditional `updateMany`, scoped to the item, the community,
 *   PENDING_REVIEW, and an ADMIN membership for `user.id`. A non-admin, an
 *   admin of another community, an admin demoted since loading the queue, and
 *   a listing already decided all match nothing, so decisions are final and
 *   races are safe.
 * - `reviewedById` is always `user.id` (from the session) and `reviewedAt` the
 *   server's current time. Approve sets PUBLISHED; reject sets ARCHIVED with
 *   the reason and note. Nothing else is read from the input.
 * - An admin may review their own listing; `reviewedById = ownerId` records it.
 * - In the same transaction, the listing's owner gets a LISTING_APPROVED or
 *   LISTING_REJECTED notification (#57). The recipient is read from the item
 *   row, never from input. If notifying fails, the decision rolls back. The
 *   reason and note aren't copied: they're final on the item and joined in
 *   when the notification is shown.
 */
export async function reviewListing(
  user: AuthenticatedUser,
  input: { communityId: string; itemId: string; decision: ReviewDecision },
  getClient: () => ReviewDb = getDb,
  notifier: Notifier = prismaNotifier,
): Promise<"reviewed" | "not_found"> {
  const reviewed = { reviewedById: user.id, reviewedAt: new Date() };
  const { decision } = input;
  const data =
    decision.decision === "approve"
      ? { status: ItemStatus.PUBLISHED, ...reviewed }
      : { status: ItemStatus.ARCHIVED, ...reviewed, reviewReason: decision.reason, reviewNote: decision.note };

  return getClient().$transaction(async (tx) => {
    const { count } = await tx.item.updateMany({
      where: { id: input.itemId, ...adminScope(user, input.communityId) },
      data,
    });
    if (count === 0) {
      return "not_found" as const;
    }

    const { ownerId } = await tx.item.findUniqueOrThrow({
      where: { id: input.itemId },
      select: { ownerId: true },
    });
    await notifier.notify(tx, {
      type: decision.decision === "approve" ? NotificationType.LISTING_APPROVED : NotificationType.LISTING_REJECTED,
      userId: ownerId,
      communityId: input.communityId,
      itemId: input.itemId,
    });
    return "reviewed" as const;
  });
}
