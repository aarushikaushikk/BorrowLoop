import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { NotificationType } from "@/generated/prisma/enums";

/**
 * The transaction client a notifier writes through. Notifications are always
 * written inside the same transaction as the event they describe, so the two
 * commit or roll back together (#57).
 */
export type NotificationTx = Pick<Prisma.TransactionClient, "notification">;

/**
 * One in-app notification to write (#57, D16: in-app only).
 *
 * - `userId` is the recipient. Callers always derive it on the server from
 *   the database, never from client input.
 * - The notification points at the record it's about instead of copying its
 *   content, so it never holds emails, locations or chat: `itemId` for the
 *   listing review types, `openRequestId` for OPEN_REQUEST_POSTED (US-4 #10).
 */
export type NotificationInput =
  | {
      type: Exclude<NotificationType, "OPEN_REQUEST_POSTED">;
      userId: string;
      communityId: string;
      itemId: string;
    }
  | {
      type: "OPEN_REQUEST_POSTED";
      userId: string;
      communityId: string;
      openRequestId: string;
    };

/** Writes notifications. Tests swap in a mock and assert on recipients and content. */
export interface Notifier {
  notify(tx: NotificationTx, input: NotificationInput): Promise<void>;
  notifyMany(tx: NotificationTx, inputs: readonly NotificationInput[]): Promise<void>;
}

/**
 * The row for one notification: only the known fields for its type, whatever
 * else was passed (a listing notice never gets an open request, and the
 * other way round).
 */
function toRow(input: NotificationInput) {
  const base = { userId: input.userId, communityId: input.communityId, type: input.type };
  return input.type === NotificationType.OPEN_REQUEST_POSTED
    ? { ...base, openRequestId: input.openRequestId }
    : { ...base, itemId: input.itemId };
}

/** The default notifier: one `Notification` row per recipient. */
export const prismaNotifier: Notifier = {
  async notify(tx, input) {
    await tx.notification.create({ data: toRow(input) });
  },
  async notifyMany(tx, inputs) {
    if (inputs.length === 0) {
      return;
    }
    await tx.notification.createMany({ data: inputs.map(toRow) });
  },
};
