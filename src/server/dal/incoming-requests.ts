import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { BorrowRequestStatus } from "@/generated/prisma/enums";
import type { AuthenticatedUser } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";

/** A pending request for one of the session user's items (US-9: the lender's chat entry before approval). */
export type IncomingPendingRequest = {
  id: string;
  item: { id: string; title: string };
  borrowerName: string | null;
  startDate: Date;
  endDate: Date;
};

/**
 * The PENDING requests for items the session user owns in `communityId`,
 * soonest start first. Scoped in the query: the item's owner is `user.id`,
 * the item is in `communityId`, and `user` is still a member there. The
 * borrower appears by display name only.
 */
export async function listIncomingPendingRequests(
  user: AuthenticatedUser,
  communityId: string,
  getClient: () => Pick<PrismaClient, "borrowRequest"> = getDb,
): Promise<IncomingPendingRequest[]> {
  const rows = await getClient().borrowRequest.findMany({
    where: {
      status: BorrowRequestStatus.PENDING,
      item: {
        ownerId: user.id,
        communityId,
        community: { memberships: { some: { userId: user.id } } },
      },
    },
    orderBy: [{ startDate: "asc" }, { id: "asc" }],
    select: {
      id: true,
      startDate: true,
      endDate: true,
      item: { select: { id: true, title: true } },
      borrower: { select: { name: true } },
    },
  });
  return rows.map((row) => ({
    id: row.id,
    item: row.item,
    borrowerName: row.borrower.name,
    startDate: row.startDate,
    endDate: row.endDate,
  }));
}
