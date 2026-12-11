import "server-only";

// Pure loan lifecycle rules (US-6, #12 AC1). No I/O, so they can be unit
// tested directly. These are the PRD's lifecycle states, deliberately separate
// from the Prisma enums: how they map onto BorrowRequest/Loan rows waits for a
// schema decision with Aarushi (there is no picked-up state in the schema yet).
//
// RED stub: types and signatures only. The behavior arrives in the GREEN step.

export type LoanState = "REQUESTED" | "APPROVED" | "PICKED_UP" | "RETURNED" | "DECLINED" | "CANCELLED";

export type LoanAction = "approve" | "decline" | "cancel" | "confirmPickup" | "confirmReturn";

/** The session user's role on this loan, derived on the server, never from input. */
export type LoanActor = "lender" | "borrower";

/**
 * - `invalid_transition`: the action isn't allowed from this state, whoever asks.
 * - `wrong_actor`: the action is allowed from this state, but not for this actor.
 */
export type LoanTransitionResult =
  | { ok: true; to: LoanState }
  | { ok: false; error: "invalid_transition" | "wrong_actor" };

/** States no action leaves. */
export const TERMINAL_LOAN_STATES: readonly LoanState[] = ["RETURNED", "DECLINED", "CANCELLED"];

export function isTerminalLoanState(state: LoanState): boolean {
  void state;
  throw new Error("not implemented");
}

/** Decides the next state for `action` by `actor` from `from`, or why it's rejected. */
export function decideLoanTransition(input: {
  from: LoanState;
  action: LoanAction;
  actor: LoanActor;
}): LoanTransitionResult {
  void input;
  throw new Error("not implemented");
}
