import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { NotificationType } from "@/generated/prisma/enums";

/**
 * What a lender is told about a moderation decision on their listing (US-8 AC5).
 * IDs only: the recipient is the item's owner, read from the database inside
 * the decision transaction. The reason and note are joined in from the
 * immutable ModerationDecision row when shown. Never the reporter.
 */
export type ModerationOutcomeEvent = {
  recipientId: string;
  communityId: string;
  itemId: string;
  moderationDecisionId: string;
  outcome: "removed" | "dismissed";
};

/** Port: runs inside the decision transaction; if it throws, the decision rolls back. */
export interface ModerationNotifier {
  decided(tx: Prisma.TransactionClient, event: ModerationOutcomeEvent): Promise<void>;
}

/** In-app notifier (D16): one LISTING_REMOVED / LISTING_REPORT_DISMISSED row for the lender. Only the known IDs are written. */
export const prismaModerationNotifier: ModerationNotifier = {
  async decided(tx, event) {
    await tx.notification.create({
      data: {
        userId: event.recipientId,
        communityId: event.communityId,
        type: event.outcome === "removed" ? NotificationType.LISTING_REMOVED : NotificationType.LISTING_REPORT_DISMISSED,
        itemId: event.itemId,
        moderationDecisionId: event.moderationDecisionId,
      },
    });
  },
};
