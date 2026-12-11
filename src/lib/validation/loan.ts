// Loan action (US-6 #12) validation shared by the server and the browser. No
// secrets or server-only imports belong here.

import { z } from "zod";
import { communityIdSchema } from "@/lib/validation/community";

/** A validated pickup, return or cancel submission. Everything else comes from the session and the database. */
export type LoanActionInput = { loanId: string };

/**
 * Pickup, return and cancel take only the loan ID. All table IDs share one
 * opaque format (Prisma `cuid()`), so it reuses the community ID schema.
 *
 * Strict: a client-supplied `status`, `borrowerId`, `lenderId`, `role` or
 * timestamp is rejected rather than ignored, so it can't be confused with
 * values the server derives. The community ID is validated separately by the
 * US-1 access guard.
 */
const loanActionSchema = z.strictObject({ loanId: communityIdSchema });

/** Validates a loan action submission, or returns `null` for anything else. */
export function parseLoanActionInput(input: unknown): LoanActionInput | null {
  const parsed = loanActionSchema.safeParse(input);
  return parsed.success ? parsed.data : null;
}
