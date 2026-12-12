import "server-only";

// Pure loan lifecycle rules (US-6, #12 AC1). No I/O, so they can be unit
// tested directly. These are the PRD's lifecycle states, deliberately separate
// from the Prisma enums: how they map onto BorrowRequest/Loan rows waits for a
// schema decision with Aarushi (there is no picked-up state in the schema yet).
//
// The actor for each transition follows the PRD's *Proposed* "Who" column
// (US-6). A lender cancelling an APPROVED loan is still a team decision and is
// rejected for now.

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
  return TERMINAL_LOAN_STATES.includes(state);
}

/** The only allowed transitions: for each state, each action's target and its actor. */
const TRANSITIONS: Readonly<Record<LoanState, Partial<Record<LoanAction, { to: LoanState; actor: LoanActor }>>>> = {
  REQUESTED: {
    approve: { to: "APPROVED", actor: "lender" },
    decline: { to: "DECLINED", actor: "lender" },
    cancel: { to: "CANCELLED", actor: "borrower" },
  },
  APPROVED: {
    cancel: { to: "CANCELLED", actor: "borrower" },
    confirmPickup: { to: "PICKED_UP", actor: "lender" },
  },
  PICKED_UP: {
    confirmReturn: { to: "RETURNED", actor: "lender" },
  },
  RETURNED: {},
  DECLINED: {},
  CANCELLED: {},
};

/**
 * Decides the next state for `action` by `actor` from `from`, or why it's
 * rejected. The transition is checked before the actor, so an action that
 * isn't allowed from `from` is `invalid_transition` whoever asks.
 */
export function decideLoanTransition(input: {
  from: LoanState;
  action: LoanAction;
  actor: LoanActor;
}): LoanTransitionResult {
  const transition = TRANSITIONS[input.from][input.action];
  if (!transition) {
    return { ok: false, error: "invalid_transition" };
  }
  if (transition.actor !== input.actor) {
    return { ok: false, error: "wrong_actor" };
  }
  return { ok: true, to: transition.to };
}
