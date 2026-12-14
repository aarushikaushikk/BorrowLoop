// Rating (US-7 #20) validation shared by the server and the browser. No
// secrets or server-only imports belong here.

import { z } from "zod";
import { communityIdSchema } from "@/lib/validation/community";

/** A validated rating submission. The rater, the person rated and the loan's state come from the session and the database. */
export type RateLoanInput = { loanId: string; score: number };

/**
 * The loan ID and a whole score from 1 to 5, as form text. Only the exact
 * strings "1"–"5" pass, so decimals, padding and leading zeros are rejected.
 *
 * Strict: a client-supplied `raterId`, `rateeId`, `comment` or `status` is
 * rejected rather than ignored, so it can't be confused with values the server
 * derives. The community ID is validated separately by the US-1 access guard.
 */
const rateLoanSchema = z.strictObject({
  loanId: communityIdSchema,
  score: z.enum(["1", "2", "3", "4", "5"]).transform(Number),
});

/** Validates a rating submission, or returns `null` for anything else. */
export function parseRateLoanInput(input: unknown): RateLoanInput | null {
  const parsed = rateLoanSchema.safeParse(input);
  return parsed.success ? parsed.data : null;
}
