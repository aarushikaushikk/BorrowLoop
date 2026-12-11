// Loan action (US-6 #12) validation shared by the server and the browser. No
// secrets or server-only imports belong here.
//
// RED stub: the signature only. The behavior arrives in the GREEN step.

/** A validated pickup, return or cancel submission. Everything else comes from the session and the database. */
export type LoanActionInput = { loanId: string };

/** Validates a loan action submission, or returns `null` for anything else. */
export function parseLoanActionInput(input: unknown): LoanActionInput | null {
  void input;
  throw new Error("not implemented");
}
