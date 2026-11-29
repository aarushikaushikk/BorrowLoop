// Loan request (US-5) validation shared by the server and the browser. No
// secrets or server-only imports belong here.

/** A validated approve/decline submission. Everything else comes from the session and the database. */
export type ReviewLoanRequestInput = { requestId: string };

/** RED placeholder (cycle 1): rejects every input. */
export function parseReviewLoanRequest(_input: unknown): ReviewLoanRequestInput | null {
  return null;
}
