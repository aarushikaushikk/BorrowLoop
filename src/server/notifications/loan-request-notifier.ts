import "server-only";
import type { Prisma } from "@/generated/prisma/client";

/**
 * What a borrower is told when the lender declines their request (US-5 AC3).
 *
 * IDs only: the recipient is the request's borrower, read from the database
 * inside the decline transaction, never from client input. No email, name,
 * location or message text.
 */
export type LoanRequestDeclinedEvent = { recipientId: string; requestId: string; itemId: string };

/**
 * Port for loan-request notifications.
 *
 * `requestDeclined` runs inside the decline transaction and receives its
 * transaction client, so a stored notification commits or rolls back together
 * with the status change. If it throws, the decline is rolled back.
 */
export interface LoanRequestNotifier {
  requestDeclined(tx: Prisma.TransactionClient, event: LoanRequestDeclinedEvent): Promise<void>;
}

/**
 * INCOMPLETE: delivers nothing.
 *
 * BorrowLoop has no notification storage or delivery channel yet. A stored
 * Notification model needs a schema change (Aarushi), a migration (explicit
 * human approval) and the delivery decision (docs/architecture.md D16). Until
 * a real implementation replaces this one, US-5 AC3 ("the borrower is
 * notified") is NOT satisfied, and nothing may report it as passing.
 */
export const incompleteNoopLoanRequestNotifier: LoanRequestNotifier = {
  async requestDeclined() {
    // Intentionally empty. See the INCOMPLETE note above.
  },
};
