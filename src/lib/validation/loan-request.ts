// Loan request (US-5) validation shared by the server and the browser. No
// secrets or server-only imports belong here.

import { z } from "zod";
import { communityIdSchema } from "@/lib/validation/community";

/** A validated approve/decline submission. Everything else comes from the session and the database. */
export type ReviewLoanRequestInput = { requestId: string };

/**
 * Approve and decline take only the request ID. All table IDs share one
 * opaque format (Prisma `cuid()`), so it reuses the community ID schema.
 *
 * Strict: a client-supplied `lenderId`, `borrowerId`, `status` or date is
 * rejected rather than ignored, so it can't be confused with values the
 * server derives. The community ID is validated separately by the US-1
 * access guard.
 */
const reviewLoanRequestSchema = z.strictObject({ requestId: communityIdSchema });

/** Validates an approve/decline submission, or returns `null` for anything else. */
export function parseReviewLoanRequest(input: unknown): ReviewLoanRequestInput | null {
  const parsed = reviewLoanRequestSchema.safeParse(input);
  return parsed.success ? parsed.data : null;
}
