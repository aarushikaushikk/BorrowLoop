import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { getDb } from "@/server/db/client";

// The daily "due tomorrow" reminder (US-6 AC2, #12).
//
// RED stub: the signature only. The behavior arrives in the GREEN step.

/** The Prisma delegates the reminder run uses. */
export type LoanReminderDb = Pick<PrismaClient, "loan" | "notification">;

/**
 * Stores one LOAN_DUE_TOMORROW notification for the borrower of every
 * picked-up loan due back the UTC day after `now`, and returns how many new
 * reminders were stored. Safe to run repeatedly or concurrently.
 */
export async function sendDueTomorrowReminders(now: Date, getClient: () => LoanReminderDb = getDb): Promise<number> {
  void now;
  void getClient;
  throw new Error("not implemented");
}
