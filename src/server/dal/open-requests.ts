import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { NotificationType, OpenRequestStatus } from "@/generated/prisma/enums";
import { fromDbDate } from "@/lib/dates/calendar-date";
import type { AuthenticatedUser } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { assertValidDayRange, type DayRange } from "@/server/domain/booking";
import { computeExpiresAt } from "@/server/domain/search/open-request";
import { prismaNotifier, type Notifier } from "@/server/notifications/notifier";

// US-4 AC3 (#10): open requests ("wanted" posts) and who hears about them.

/** The Prisma surface open requests use. Writes run in one interactive transaction. */
export type OpenRequestDb = Pick<PrismaClient, "$transaction" | "openRequest">;

/** How many open requests the search page shows at most. */
export const OPEN_REQUESTS_LIMIT = 50;

export type CreateOpenRequestInput = {
  communityId: string;
  description: string;
  range: DayRange | null;
};

/** One open request as members of its community see it. Never an email. */
export type OpenRequestView = {
  id: string;
  description: string;
  startDate: Date | null;
  endDate: Date | null;
  requesterName: string | null;
  /** Whether the session user posted it (they may close it). */
  mine: boolean;
  createdAt: Date;
};

/**
 * Posts an open request by `user` in `communityId` and notifies every other
 * member of that community, in one transaction.
 *
 * - "not_found" (nothing written) unless `user` is a member there.
 * - The requester is `user` (from the session), and the expiry is computed
 *   here: the day after the end date, or 14 days without dates.
 * - Recipients are read from the community's memberships inside the same
 *   transaction, never from input, and exclude the requester. If notifying
 *   fails, the request is rolled back and the error propagates.
 * Throws a RangeError for an invalid range, before any query.
 */
export async function createOpenRequest(
  user: AuthenticatedUser,
  input: CreateOpenRequestInput,
  getClient: () => OpenRequestDb = getDb,
  notifier: Notifier = prismaNotifier,
): Promise<{ id: string } | "not_found"> {
  if (input.range) {
    assertValidDayRange(input.range);
  }
  const { range } = input;

  return getClient().$transaction(async (tx) => {
    const membership = await tx.membership.findUnique({
      where: { userId_communityId: { userId: user.id, communityId: input.communityId } },
      select: { id: true },
    });
    if (!membership) {
      return "not_found" as const;
    }

    const created = await tx.openRequest.create({
      data: {
        communityId: input.communityId,
        requesterId: user.id,
        description: input.description,
        startDate: range?.startDate ?? null,
        endDate: range?.endDate ?? null,
        expiresAt: computeExpiresAt(new Date(), range ? fromDbDate(range.endDate) : null),
      },
      select: { id: true },
    });

    const members = await tx.membership.findMany({
      where: { communityId: input.communityId, userId: { not: user.id } },
      select: { userId: true },
    });
    if (members.length > 0) {
      await notifier.notifyMany(
        tx,
        members.map((member) => ({
          type: NotificationType.OPEN_REQUEST_POSTED,
          userId: member.userId,
          communityId: input.communityId,
          openRequestId: created.id,
        })),
      );
    }
    return created;
  });
}

/**
 * The community's OPEN requests that haven't expired by `now`, newest first,
 * at most `OPEN_REQUESTS_LIMIT`. Scoped in the query to a community `user`
 * belongs to, so anyone else gets `[]`. Shows the requester's name, never an
 * email.
 */
export async function listOpenRequests(
  user: AuthenticatedUser,
  communityId: string,
  now: Date,
  getClient: () => OpenRequestDb = getDb,
): Promise<OpenRequestView[]> {
  const rows = await getClient().openRequest.findMany({
    where: {
      communityId,
      community: { memberships: { some: { userId: user.id } } },
      status: OpenRequestStatus.OPEN,
      expiresAt: { gt: now },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: OPEN_REQUESTS_LIMIT,
    select: {
      id: true,
      description: true,
      startDate: true,
      endDate: true,
      createdAt: true,
      requester: { select: { id: true, name: true } },
    },
  });
  return rows.map((row) => ({
    id: row.id,
    description: row.description,
    startDate: row.startDate,
    endDate: row.endDate,
    requesterName: row.requester.name,
    mine: row.requester.id === user.id,
    createdAt: row.createdAt,
  }));
}

/**
 * Closes `user`'s own OPEN request in `communityId` with one conditional
 * update, scoped to the requester, the status and `user`'s membership.
 * Anyone else's request, a closed one, or a requester who left all match
 * nothing: "not_found".
 */
export async function closeOpenRequest(
  user: AuthenticatedUser,
  input: { communityId: string; openRequestId: string },
  getClient: () => OpenRequestDb = getDb,
): Promise<"closed" | "not_found"> {
  const { count } = await getClient().openRequest.updateMany({
    where: {
      id: input.openRequestId,
      communityId: input.communityId,
      requesterId: user.id,
      status: OpenRequestStatus.OPEN,
      community: { memberships: { some: { userId: user.id } } },
    },
    data: { status: OpenRequestStatus.CLOSED },
  });
  return count === 1 ? "closed" : "not_found";
}
