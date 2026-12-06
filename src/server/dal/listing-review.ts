import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import type { ItemCategory, ItemCondition } from "@/generated/prisma/enums";
import type { ReviewDecision } from "@/lib/items/review-reasons";
import type { AuthenticatedUser } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";

/** The Prisma delegates the review queue uses. */
type ReviewDb = Pick<PrismaClient, "item">;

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
  photo: { url: string; width: number | null; height: number | null } | null;
};

/**
 * Lists the community's listings awaiting review, oldest first, for an admin
 * of that community.
 *
 * RED placeholder (Task 4): always empty.
 */
export async function listPendingListings(
  user: AuthenticatedUser,
  communityId: string,
  getClient: () => ReviewDb = getDb,
): Promise<PendingListing[]> {
  void user;
  void communityId;
  void getClient;
  return [];
}

/**
 * Records an admin's decision on a listing awaiting review.
 *
 * RED placeholder (Task 4): always "not_found".
 */
export async function reviewListing(
  user: AuthenticatedUser,
  input: { communityId: string; itemId: string; decision: ReviewDecision },
  getClient: () => ReviewDb = getDb,
): Promise<"reviewed" | "not_found"> {
  void user;
  void input;
  void getClient;
  return "not_found";
}
