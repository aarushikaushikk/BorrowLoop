import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import {
  CommunityRole,
  ItemStatus,
  NotificationType,
  type ItemCategory,
  type ItemCondition,
} from "@/generated/prisma/enums";
import type { UploadedImage } from "@/lib/cloudinary";
import type { AuthenticatedUser } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { prismaNotifier, type Notifier } from "@/server/notifications/notifier";

/** The Prisma delegates draft listings use. */
type DraftDb = Pick<PrismaClient, "item" | "membership" | "$transaction">;

/** What the upload step stores as a draft. `ownerId` is never part of it. */
export type DraftListingInput = {
  communityId: string;
  title: string;
  description: string;
  category: ItemCategory;
  condition: ItemCondition;
  photo: UploadedImage;
};

/** The lender's edited fields from the listing form. */
export type SubmitDraftInput = {
  itemId: string;
  title: string;
  description: string;
  category: ItemCategory;
  condition: ItemCondition;
};

/**
 * Saves a DRAFT listing with its first photo for `user`, or returns
 * "not_found" when `user` isn't a member of the community.
 *
 * - `user` must come from the server session. `ownerId` is always `user.id`
 *   and the status is always DRAFT; only the named input fields are read, so
 *   extra fields such as `ownerId` or `status` are ignored.
 * - The membership check and the create run in one transaction, as defence in
 *   depth behind the caller's own access check.
 */
export async function createDraftListing(
  user: AuthenticatedUser,
  input: DraftListingInput,
  getClient: () => DraftDb = getDb,
): Promise<{ id: string } | "not_found"> {
  return getClient().$transaction(async (tx) => {
    const membership = await tx.membership.findUnique({
      where: { userId_communityId: { userId: user.id, communityId: input.communityId } },
      select: { id: true },
    });
    if (!membership) {
      return "not_found" as const;
    }

    return tx.item.create({
      data: {
        ownerId: user.id,
        communityId: input.communityId,
        title: input.title,
        description: input.description,
        category: input.category,
        condition: input.condition,
        status: ItemStatus.DRAFT,
        photos: {
          create: {
            url: input.photo.url,
            publicId: input.photo.publicId,
            width: input.photo.width,
            height: input.photo.height,
            position: 0,
          },
        },
      },
      select: { id: true },
    });
  });
}

/**
 * Saves the lender's edited fields to `user`'s draft and holds it for admin
 * review. Returns "not_found" when no draft matches the scope.
 *
 * - One conditional `updateMany`, scoped to the draft id, `user` as owner,
 *   DRAFT status, and `user`'s membership of the item's community. Another
 *   user's draft, a draft that's already submitted, and a removed member all
 *   simply match nothing, so `updateMany` reports a count of 0.
 * - The status is always PENDING_REVIEW, never from input or the stored
 *   flagReason. Only the four edited fields, that status, and `submittedAt`
 *   (the server's current time, which starts the review wait) are written.
 * - In the same transaction, the community's admins get a LISTING_SUBMITTED
 *   notification (#57). The community comes from the item row and the
 *   recipients from its ADMIN memberships, never from input. A lender who is
 *   an admin isn't told about their own listing. If notifying fails, the
 *   submission rolls back.
 */
export async function submitDraftListing(
  user: AuthenticatedUser,
  input: SubmitDraftInput,
  getClient: () => DraftDb = getDb,
  notifier: Notifier = prismaNotifier,
): Promise<"submitted" | "not_found"> {
  return getClient().$transaction(async (tx) => {
    const { count } = await tx.item.updateMany({
      where: {
        id: input.itemId,
        ownerId: user.id,
        status: ItemStatus.DRAFT,
        community: { memberships: { some: { userId: user.id } } },
      },
      data: {
        title: input.title,
        description: input.description,
        category: input.category,
        condition: input.condition,
        status: ItemStatus.PENDING_REVIEW,
        submittedAt: new Date(),
      },
    });
    if (count === 0) {
      return "not_found" as const;
    }

    const { communityId } = await tx.item.findUniqueOrThrow({
      where: { id: input.itemId },
      select: { communityId: true },
    });
    const admins = await tx.membership.findMany({
      where: { communityId, role: CommunityRole.ADMIN, userId: { not: user.id } },
      select: { userId: true },
    });
    if (admins.length > 0) {
      await notifier.notifyMany(
        tx,
        admins.map((admin) => ({
          type: NotificationType.LISTING_SUBMITTED,
          userId: admin.userId,
          communityId,
          itemId: input.itemId,
        })),
      );
    }
    return "submitted" as const;
  });
}
