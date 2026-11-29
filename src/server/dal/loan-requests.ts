import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import type { AuthenticatedUser } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import type { DayRange } from "@/server/domain/booking";
import type { LoanRequestNotifier } from "@/server/notifications/loan-request-notifier";

/** The Prisma surface loan requests use. Every mutation runs in one interactive transaction. */
export type LoanRequestDb = Pick<PrismaClient, "$transaction">;

export type CreateLoanRequestResult = { id: string } | "not_found" | "own_item" | "unavailable";
export type ApproveLoanRequestResult = "approved" | "unavailable" | "not_found";
export type DeclineLoanRequestResult = "declined" | "not_found";

/** RED placeholder (cycle 2): reports not_found and touches nothing. */
export async function createLoanRequest(
  _user: AuthenticatedUser,
  _input: { communityId: string; itemId: string; range: DayRange },
  _getClient: () => LoanRequestDb = getDb,
): Promise<CreateLoanRequestResult> {
  return "not_found";
}

/** RED placeholder (cycle 2): reports not_found and touches nothing. */
export async function approveLoanRequest(
  _user: AuthenticatedUser,
  _input: { communityId: string; requestId: string },
  _getClient: () => LoanRequestDb = getDb,
): Promise<ApproveLoanRequestResult> {
  return "not_found";
}

/** RED placeholder (cycle 2): reports not_found and touches nothing. */
export async function declineLoanRequest(
  _user: AuthenticatedUser,
  _input: { communityId: string; requestId: string },
  _notifier: LoanRequestNotifier,
  _getClient: () => LoanRequestDb = getDb,
): Promise<DeclineLoanRequestResult> {
  return "not_found";
}
