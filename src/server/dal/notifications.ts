import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { ItemStatus, NotificationType } from "@/generated/prisma/enums";
import { toReviewReason, type ReviewReasonCode } from "@/lib/items/review-reasons";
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
    | {
        /** For a borrower: the lender declined this request (US-5 AC3); the dates stay open. */
        kind: "loan_request_declined";
        listing: { id: string; title: string };
        request: { id: string; startDate: Date; endDate: Date };
      }
    | {
        /** For a borrower: their picked-up loan is due back tomorrow (US-6 AC2). */
        kind: "loan_due_tomorrow";
        listing: { id: string; title: string };
        loan: { id: string; endDate: Date };
      }
    | {
        /** For a lender: an admin removed their listing after a report (US-8 AC5). Reason and note are the admin's. */
        kind: "listing_removed";
        listing: { id: string; title: string };
        decision: { reason: string; note: string | null };
      }
    | {
        /** For a lender: a report on their listing was dismissed; it stays live (US-8 AC5). */
        kind: "listing_report_dismissed";
        listing: { id: string; title: string };
        decision: { reason: string; note: string | null };
      }
    | {
        /** For a member: someone else in the community is looking for something (US-4 AC3). */
        kind: "open_request_posted";
        openRequest: {
          id: string;
          description: string;
          requesterName: string | null;
          startDate: Date | null;
          endDate: Date | null;
        };
      }
  );

/** How many notifications the page shows at most. */
export const NOTIFICATIONS_LIMIT = 50;

/** Only `user`'s notifications, in communities they still belong to. */
function userScope(user: AuthenticatedUser) {
  return { userId: user.id, community: { memberships: { some: { userId: user.id } } } };
}

/**
 * Lists `user`'s notifications, newest first, at most `limit`.
 *
 * - Scoped in the query: `userId` is the session user, and the notification's
 *   community must still have a membership for them, so someone who left or
 *   was removed stops seeing that community's notifications.
 * - The content is joined in from the listing: its title, the lender's name
 *   (never an email), and for a rejection the final reason and note.
 * - A declined request shows the listing's title and the requested dates.
 * - A due-tomorrow reminder (US-6 AC2) shows the item's title and the loan's
 *   end date.
 * - An open request notice (US-4 AC3) has no listing: it shows the request's
 *   description, dates and the requester's name (never an email).
 * - A notification whose listing (or, for a decline, request; for a reminder,
 *   loan; for an open request notice, the request) is gone is skipped.
 */
export async function listNotifications(
  user: AuthenticatedUser,
  getClient: () => NotificationsDb = getDb,
  limit: number = NOTIFICATIONS_LIMIT,
): Promise<NotificationView[]> {
  const rows = await getClient().notification.findMany({
    where: userScope(user),
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit,
    select: {
      id: true,
      type: true,
      createdAt: true,
      readAt: true,
      community: { select: { id: true, name: true } },
      item: {
        select: {
          id: true,
          title: true,
          status: true,
          reviewReason: true,
          reviewNote: true,
          owner: { select: { name: true } },
        },
      },
      borrowRequest: { select: { id: true, startDate: true, endDate: true } },
      loan: { select: { id: true, endDate: true } },
      moderationDecision: { select: { reason: true, note: true } },
      openRequest: {
        select: { id: true, description: true, startDate: true, endDate: true, requester: { select: { name: true } } },
      },
    },
  });

  return rows.flatMap((row): NotificationView[] => {
    const base = { id: row.id, createdAt: row.createdAt, read: row.readAt !== null, community: row.community };
    if (row.type === NotificationType.OPEN_REQUEST_POSTED) {
      const { openRequest } = row;
      if (!openRequest) {
        return [];
      }
      return [
        {
          ...base,
          kind: "open_request_posted",
          openRequest: {
            id: openRequest.id,
            description: openRequest.description,
            requesterName: openRequest.requester.name,
            startDate: openRequest.startDate,
            endDate: openRequest.endDate,
          },
        },
      ];
    }

    const { item } = row;
    if (!item) {
      return [];
    }
    switch (row.type) {
      case NotificationType.LISTING_SUBMITTED:
        return [
          {
            ...base,
            kind: "listing_submitted",
            listing: {
              id: item.id,
              title: item.title,
              lenderName: item.owner.name,
              awaitingReview: item.status === ItemStatus.PENDING_REVIEW,
            },
          },
        ];
      case NotificationType.LISTING_APPROVED:
        return [{ ...base, kind: "listing_approved", listing: { id: item.id, title: item.title } }];
      case NotificationType.LISTING_REJECTED:
        return [
          {
            ...base,
            kind: "listing_rejected",
            listing: {
              id: item.id,
              title: item.title,
              reason: toReviewReason(item.reviewReason),
              note: item.reviewNote,
            },
          },
        ];
      case NotificationType.LOAN_REQUEST_DECLINED: {
        const request = row.borrowRequest;
        if (!request) {
          return [];
        }
        return [
          {
            ...base,
            kind: "loan_request_declined",
            listing: { id: item.id, title: item.title },
            request: { id: request.id, startDate: request.startDate, endDate: request.endDate },
          },
        ];
      }
      case NotificationType.LOAN_DUE_TOMORROW: {
        const { loan } = row;
        if (!loan) {
          return [];
        }
        return [
          {
            ...base,
            kind: "loan_due_tomorrow",
            listing: { id: item.id, title: item.title },
            loan: { id: loan.id, endDate: loan.endDate },
          },
        ];
      }
      case NotificationType.LISTING_REMOVED:
      case NotificationType.LISTING_REPORT_DISMISSED: {
        const { moderationDecision } = row;
        if (!moderationDecision) {
          return [];
        }
        const kind = row.type === NotificationType.LISTING_REMOVED ? "listing_removed" : "listing_report_dismissed";
        return [
          {
            ...base,
            kind,
            listing: { id: item.id, title: item.title },
            decision: { reason: moderationDecision.reason, note: moderationDecision.note },
          },
        ];
      }
    }
  });
}

/** Counts `user`'s unread notifications, with the same scope as the list. */
export async function countUnreadNotifications(
  user: AuthenticatedUser,
  getClient: () => NotificationsDb = getDb,
): Promise<number> {
  return getClient().notification.count({ where: { ...userScope(user), readAt: null } });
}

/**
 * Marks `user`'s unread notifications created up to `upTo` as read, and
 * returns how many it marked. A notification that arrives after the page
 * was loaded stays unread. Only `readAt` (the server's current time) is written.
 */
export async function markNotificationsRead(
  user: AuthenticatedUser,
  upTo: Date,
  getClient: () => NotificationsDb = getDb,
): Promise<number> {
  const { count } = await getClient().notification.updateMany({
    where: { userId: user.id, readAt: null, createdAt: { lte: upTo } },
    data: { readAt: new Date() },
  });
  return count;
}
