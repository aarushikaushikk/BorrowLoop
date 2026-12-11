import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { NotificationType } from "@/generated/prisma/enums";

/**
 * What a borrower is told when the lender declines their request (US-5 AC3).
 *
 * IDs only: the recipient is the request's borrower, read from the database
 * inside the decline transaction, and the community is the one the locked
 * item belongs to; neither comes from client input. No email, name,
 * location or message text.
 */
export type LoanRequestDeclinedEvent = { recipientId: string; communityId: string; requestId: string; itemId: string };

/**
 * Port for loan-request notifications.
 *
 * `requestDeclined` runs inside the decline transaction and receives its
 * transaction client, so a stored notification commits or rolls back together
 * with the status change. If it throws, the decline is rolled back.
 */
export interface LoanRequestNotifier {
  requestDeclined(tx: Prisma.TransactionClient, event: LoanRequestDeclinedEvent): Promise<void>;
}

/**
 * The in-app notifier (US-5 AC3, #57/D16): one `LOAN_REQUEST_DECLINED`
 * Notification row for the borrower, written through the decline
 * transaction's client so it commits or rolls back with the decline. Only the
 * known IDs are written, whatever else the event carries. The decline only
 * succeeds once per request (PENDING lock), so it can't notify twice.
 */
export const prismaLoanRequestNotifier: LoanRequestNotifier = {
  async requestDeclined(tx, event) {
    await tx.notification.create({
      data: {
        userId: event.recipientId,
        communityId: event.communityId,
        type: NotificationType.LOAN_REQUEST_DECLINED,
        itemId: event.itemId,
        borrowRequestId: event.requestId,
      },
    });
  },
};
