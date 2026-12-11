import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import type { AuthenticatedUser } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import type { LoanActor, LoanState } from "@/server/domain/loan-lifecycle";

// Loans after approval (US-6 #12): pickup, return, borrower cancellation, and
// the participant-only "My loans" list.
//
// RED stub: types and signatures only. The behavior arrives in the GREEN step.

/** The Prisma surface loans use. Every mutation runs in one interactive transaction. */
export type LoanDb = Pick<PrismaClient, "$transaction" | "loan">;

/** The actions a participant can take on a loan from "My loans". */
export type LoanTransitionAction = "confirmPickup" | "confirmReturn" | "cancel";

/**
 * - `ok`: the loan moved to its next state.
 * - `not_found`: the user isn't a participant of a loan in this community, or
 *   is no longer a member there. Nothing about the loan is revealed.
 * - `not_allowed`: the loan exists for this participant, but the lifecycle
 *   refuses the action from its current state or by this participant.
 */
export type TransitionLoanResult = "ok" | "not_found" | "not_allowed";

/** One loan on the session user's "My loans" page. */
export type MyLoan = {
  id: string;
  /** The session user's side of the loan. */
  role: LoanActor;
  state: Extract<LoanState, "APPROVED" | "PICKED_UP" | "RETURNED" | "CANCELLED">;
  item: { id: string; title: string };
  /** The other participant's display name (never an email). */
  otherPartyName: string | null;
  startDate: Date;
  endDate: Date;
  overdue: boolean;
};

export async function transitionLoan(
  user: AuthenticatedUser,
  input: { communityId: string; loanId: string; action: LoanTransitionAction },
  now: Date = new Date(),
  getClient: () => LoanDb = getDb,
): Promise<TransitionLoanResult> {
  void user;
  void input;
  void now;
  void getClient;
  throw new Error("not implemented");
}

export async function listMyLoans(
  user: AuthenticatedUser,
  communityId: string,
  now: Date,
  getClient: () => LoanDb = getDb,
): Promise<MyLoan[]> {
  void user;
  void communityId;
  void now;
  void getClient;
  throw new Error("not implemented");
}
