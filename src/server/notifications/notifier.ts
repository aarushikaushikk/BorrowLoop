import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { NotificationType } from "@/generated/prisma/enums";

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
 * - The notification points at the record it's about (`itemId`) instead of
 *   copying its content, so it never holds emails, locations or chat.
 * - Later stories (US-4, US-6, US-8) extend this into a union on `type`, each
 *   with its own reference.
 */
export type NotificationInput = {
  type: NotificationType;
  userId: string;
  communityId: string;
  itemId: string;
};

/** Writes notifications. Tests swap in a mock and assert on recipients and content. */
export interface Notifier {
  notify(tx: NotificationTx, input: NotificationInput): Promise<void>;
  notifyMany(tx: NotificationTx, inputs: readonly NotificationInput[]): Promise<void>;
}

/** The row for one notification: only the four known fields, whatever else was passed. */
function toRow(input: NotificationInput) {
  return { userId: input.userId, communityId: input.communityId, type: input.type, itemId: input.itemId };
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
