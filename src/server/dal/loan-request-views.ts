import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { BorrowRequestStatus, ItemStatus } from "@/generated/prisma/enums";
import { fromDbDate, toDbDate, type CalendarDate } from "@/lib/dates/calendar-date";
import type { AuthenticatedUser } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { RESERVING_LOAN_STATUSES } from "@/server/dal/loans";

/** The Prisma delegates the item page's booking read uses. */
export type LoanRequestViewDb = Pick<PrismaClient, "item">;

/** Dates reserved by an approved or picked-up loan, as any member sees them: dates only. */
export type ReservedRange = { startDate: CalendarDate; endDate: CalendarDate };

/** A pending request as the item's owner sees it: dates and the borrower's display name only. */
export type OwnerPendingRequest = { id: string; startDate: CalendarDate; endDate: CalendarDate; borrowerName: string | null };

/** One of the viewer's own requests for the item, with its status. */
export type OwnLoanRequest = { id: string; startDate: CalendarDate; endDate: CalendarDate; status: BorrowRequestStatus };

/**
 * Booking data for the item page.
 * - `reserved`: every member sees these.
 * - `pendingRequests`: only ever non-empty for the item's owner.
 * - `myRequests`: only the viewer's own requests; empty for the owner.
 */
export type ItemBookingView = {
  reserved: ReservedRange[];
  pendingRequests: OwnerPendingRequest[];
  myRequests: OwnLoanRequest[];
};

/**
 * Loads booking data for a PUBLISHED item for `user` (from the session), or
 * `null` when the item isn't visible to them.
 *
 * - Scoped in the query exactly like US-3's `getItemAvailability`: the item
 *   must be PUBLISHED, in `communityId`, and that community must have a
 *   membership for `user.id`.
 * - Only entries that haven't ended (`endDate >= today`, inclusive) are
 *   returned. Ended loans and requests stay in the database.
 * - Reserved dates come from reserving loans only (approved, picked up, legacy
 *   OVERDUE); pending requests
 *   reserve nothing. They carry dates only.
 * - The owner gets PENDING requests with the borrower's display name, and no
 *   IDs or emails. Everyone else gets only their own requests, filtered by
 *   `user.id` in the query, so other borrowers' rows are never read.
 * The owner ID is used for the owner check and never returned.
 */
export async function getItemBookingView(
  user: AuthenticatedUser,
  input: { communityId: string; itemId: string },
  today: CalendarDate,
  getClient: () => LoanRequestViewDb = getDb,
): Promise<ItemBookingView | null> {
  const notEnded = { endDate: { gte: toDbDate(today) } };
  const byStart = [{ startDate: "asc" as const }, { id: "asc" as const }];

  const row = await getClient().item.findFirst({
    where: {
      id: input.itemId,
      communityId: input.communityId,
      status: ItemStatus.PUBLISHED,
      community: { memberships: { some: { userId: user.id } } },
    },
    select: {
      ownerId: true,
      loans: {
        where: { status: { in: [...RESERVING_LOAN_STATUSES] }, ...notEnded },
        select: { startDate: true, endDate: true },
        orderBy: byStart,
      },
      borrowRequests: {
        where: {
          ...notEnded,
          OR: [{ borrowerId: user.id }, { status: BorrowRequestStatus.PENDING, item: { ownerId: user.id } }],
        },
        select: {
          id: true,
          startDate: true,
          endDate: true,
          status: true,
          borrowerId: true,
          borrower: { select: { name: true } },
        },
        orderBy: byStart,
      },
    },
  });
  if (!row) {
    return null;
  }

  const reserved = row.loans.map((loan) => ({ startDate: fromDbDate(loan.startDate), endDate: fromDbDate(loan.endDate) }));

  if (row.ownerId === user.id) {
    // Owner only: pending requests with a display name, built field by field.
    return {
      reserved,
      pendingRequests: row.borrowRequests
        .filter((request) => request.status === BorrowRequestStatus.PENDING)
        .map((request) => ({
          id: request.id,
          startDate: fromDbDate(request.startDate),
          endDate: fromDbDate(request.endDate),
          borrowerName: request.borrower.name,
        })),
      myRequests: [],
    };
  }

  return {
    reserved,
    pendingRequests: [],
    myRequests: row.borrowRequests
      .filter((request) => request.borrowerId === user.id)
      .map((request) => ({
        id: request.id,
        startDate: fromDbDate(request.startDate),
        endDate: fromDbDate(request.endDate),
        status: request.status,
      })),
  };
}
