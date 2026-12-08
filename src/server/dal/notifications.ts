import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import type { ReviewReasonCode } from "@/lib/items/review-reasons";
import type { AuthenticatedUser } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";

/** The Prisma delegate notifications use. */
type NotificationsDb = Pick<PrismaClient, "notification">;

/** What every notification shows. */
type NotificationBase = {
  id: string;
  createdAt: Date;
  read: boolean;
  community: { id: string; name: string };
};

/**
 * One of the user's notifications, as the notifications page shows it (#57).
 * Content is joined in from the listing; never an email, location or chat.
 */
export type NotificationView = NotificationBase &
  (
    | {
        kind: "listing_submitted";
        /** For an admin: a lender submitted this listing for review. */
        listing: { id: string; title: string; lenderName: string | null; awaitingReview: boolean };
      }
    | { kind: "listing_approved"; listing: { id: string; title: string } }
    | {
        kind: "listing_rejected";
        listing: { id: string; title: string; reason: ReviewReasonCode | null; note: string | null };
      }
  );

/** How many notifications the page shows at most. */
export const NOTIFICATIONS_LIMIT = 50;

// RED stubs (#57 step 3): not implemented yet.

export async function listNotifications(
  _user: AuthenticatedUser,
  _getClient: () => NotificationsDb = getDb,
  _limit: number = NOTIFICATIONS_LIMIT,
): Promise<NotificationView[]> {
  return [];
}

export async function countUnreadNotifications(
  _user: AuthenticatedUser,
  _getClient: () => NotificationsDb = getDb,
): Promise<number> {
  return 0;
}

export async function markNotificationsRead(
  _user: AuthenticatedUser,
  _upTo: Date,
  _getClient: () => NotificationsDb = getDb,
): Promise<number> {
  return 0;
}
