import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import type { ReviewReasonCode } from "@/lib/items/review-reasons";
import type { AuthenticatedUser } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";

/** The Prisma delegates "My listings" uses. */
type MyListingsDb = Pick<PrismaClient, "item">;

/** One of the lender's own listings, as shown on "My listings". */
export type MyListing = {
  id: string;
  title: string;
  state: "awaiting_review" | "live" | "not_approved";
  submittedAt: Date | null;
  reviewReason: ReviewReasonCode | null;
  reviewNote: string | null;
};

/**
 * Lists `user`'s own submitted listings in a community.
 *
 * RED placeholder (Task 7): always empty.
 */
export async function listMyListings(
  user: AuthenticatedUser,
  communityId: string,
  getClient: () => MyListingsDb = getDb,
): Promise<MyListing[]> {
  void user;
  void communityId;
  void getClient;
  return [];
}
