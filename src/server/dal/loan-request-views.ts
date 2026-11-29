import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import type { BorrowRequestStatus } from "@/generated/prisma/enums";
import type { CalendarDate } from "@/lib/dates/calendar-date";
import type { AuthenticatedUser } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";

/** The Prisma delegates the item page's booking read uses. */
export type LoanRequestViewDb = Pick<PrismaClient, "item">;

/** Dates reserved by an ACTIVE or OVERDUE loan, as any member sees them: dates only. */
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

/** RED placeholder (cycle 4): never finds the item. */
export async function getItemBookingView(
  _user: AuthenticatedUser,
  _input: { communityId: string; itemId: string },
  _today: CalendarDate,
  _getClient: () => LoanRequestViewDb = getDb,
): Promise<ItemBookingView | null> {
  return null;
}
