import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { LoanStatus, NotificationType } from "@/generated/prisma/enums";
import { getDb } from "@/server/db/client";
import { isDueTomorrow } from "@/server/domain/loan-due-dates";

// The daily "due tomorrow" reminder (US-6 AC2, #12).
//
// Provisional (pending team confirmation): only picked-up loans are eligible
// (the legacy OVERDUE status reads as picked up), and "tomorrow" is the UTC
// day after the run (src/server/domain/loan-due-dates.ts).

/** The Prisma delegates the reminder run uses. */
export type LoanReminderDb = Pick<PrismaClient, "loan" | "notification">;

const DAY_MS = 86_400_000;

/** UTC midnight of the day after `now`, as a `@db.Date` value. */
function tomorrowUtc(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) + DAY_MS);
}

/**
 * Stores one LOAN_DUE_TOMORROW notification for the borrower of every
 * picked-up loan due back the UTC day after `now`, and returns how many new
 * reminders were stored.
 *
 * - The recipient is the loan's borrower, read from the database, and only
 *   while they're still a member of the item's community.
 * - The reminder points at the loan and its item; it copies no content.
 * - Safe to run repeatedly or concurrently: the database allows one reminder
 *   per loan (`@@unique([type, loanId])`), and duplicates are skipped.
 */
export async function sendDueTomorrowReminders(now: Date, getClient: () => LoanReminderDb = getDb): Promise<number> {
  const client = getClient();
  const loans = await client.loan.findMany({
    where: { status: { in: [LoanStatus.PICKED_UP, LoanStatus.OVERDUE] }, endDate: tomorrowUtc(now) },
    select: {
      id: true,
      borrowerId: true,
      endDate: true,
      item: { select: { id: true, communityId: true } },
      borrower: { select: { memberships: { select: { communityId: true } } } },
    },
  });

  const reminders = loans
    .filter((loan) => isDueTomorrow({ state: "PICKED_UP", endDate: loan.endDate }, now))
    .filter((loan) => loan.borrower.memberships.some((m) => m.communityId === loan.item.communityId))
    .map((loan) => ({
      userId: loan.borrowerId,
      communityId: loan.item.communityId,
      type: NotificationType.LOAN_DUE_TOMORROW,
      itemId: loan.item.id,
      loanId: loan.id,
    }));
  if (reminders.length === 0) {
    return 0;
  }

  const { count } = await client.notification.createMany({ data: reminders, skipDuplicates: true });
  return count;
}
