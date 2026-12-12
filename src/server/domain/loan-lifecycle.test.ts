import { describe, expect, it, vi } from "vitest";
import {
  decideLoanTransition,
  isTerminalLoanState,
  type LoanAction,
  type LoanActor,
  type LoanState,
} from "@/server/domain/loan-lifecycle";

vi.mock("server-only", () => ({}));

// US-6 (#12) AC1: a loan moves only through Requested → Approved → Picked up
// → Returned (or Declined / Cancelled); any other transition is rejected.
//
// The actors come from the PRD's *Proposed* "Who" column (US-6). A lender
// cancelling an Approved loan is still a team decision; it is rejected here
// provisionally (decided 2026-12-10 for this checkpoint).

const STATES: readonly LoanState[] = ["REQUESTED", "APPROVED", "PICKED_UP", "RETURNED", "DECLINED", "CANCELLED"];
const ACTIONS: readonly LoanAction[] = ["approve", "decline", "cancel", "confirmPickup", "confirmReturn"];
const ACTORS: readonly LoanActor[] = ["lender", "borrower"];

type Allowed = { from: LoanState; action: LoanAction; actor: LoanActor; to: LoanState };

const ALLOWED: readonly Allowed[] = [
  { from: "REQUESTED", action: "approve", actor: "lender", to: "APPROVED" },
  { from: "REQUESTED", action: "decline", actor: "lender", to: "DECLINED" },
  { from: "REQUESTED", action: "cancel", actor: "borrower", to: "CANCELLED" },
  { from: "APPROVED", action: "cancel", actor: "borrower", to: "CANCELLED" },
  { from: "APPROVED", action: "confirmPickup", actor: "lender", to: "PICKED_UP" },
  { from: "PICKED_UP", action: "confirmReturn", actor: "lender", to: "RETURNED" },
];

function other(actor: LoanActor): LoanActor {
  return actor === "lender" ? "borrower" : "lender";
}

function isAllowedPair(from: LoanState, action: LoanAction): boolean {
  return ALLOWED.some((allowed) => allowed.from === from && allowed.action === action);
}

const DISALLOWED_PAIRS = STATES.flatMap((from) =>
  ACTIONS.filter((action) => !isAllowedPair(from, action)).flatMap((action) =>
    ACTORS.map((actor) => [from, action, actor] as const),
  ),
);

describe("decideLoanTransition: allowed transitions", () => {
  it.each(ALLOWED.map((t) => [t.from, t.action, t.actor, t.to] as const))(
    "%s --%s (%s)--> %s",
    (from, action, actor, to) => {
      expect(decideLoanTransition({ from, action, actor })).toEqual({ ok: true, to });
    },
  );
});

describe("decideLoanTransition: wrong actor on an allowed transition", () => {
  it.each(ALLOWED.map((t) => [t.from, t.action, other(t.actor)] as const))(
    "rejects %s --%s by the %s",
    (from, action, actor) => {
      expect(decideLoanTransition({ from, action, actor })).toEqual({ ok: false, error: "wrong_actor" });
    },
  );

  it("rejects a lender cancelling an APPROVED loan (provisional, pending team decision)", () => {
    expect(decideLoanTransition({ from: "APPROVED", action: "cancel", actor: "lender" })).toEqual({
      ok: false,
      error: "wrong_actor",
    });
  });
});

describe("decideLoanTransition: every other transition is rejected", () => {
  it("covers all 6 × 5 × 2 combinations between the allowed and rejected tables", () => {
    expect(ALLOWED.length * ACTORS.length + DISALLOWED_PAIRS.length).toBe(STATES.length * ACTIONS.length * ACTORS.length);
  });

  it.each(DISALLOWED_PAIRS)("rejects %s --%s (%s) as invalid_transition", (from, action, actor) => {
    expect(decideLoanTransition({ from, action, actor })).toEqual({ ok: false, error: "invalid_transition" });
  });

  it.each([
    ["skipping approval", "REQUESTED", "confirmPickup", "lender"],
    ["skipping pickup", "APPROVED", "confirmReturn", "lender"],
    ["approving twice", "APPROVED", "approve", "lender"],
    ["declining an approved loan", "APPROVED", "decline", "lender"],
    ["cancelling after pickup", "PICKED_UP", "cancel", "borrower"],
    ["picking up twice", "PICKED_UP", "confirmPickup", "lender"],
  ] as const)("rejects %s", (_label, from, action, actor) => {
    expect(decideLoanTransition({ from, action, actor })).toEqual({ ok: false, error: "invalid_transition" });
  });

  it("checks the transition before the actor: a disallowed pair is invalid_transition for both actors", () => {
    for (const actor of ACTORS) {
      expect(decideLoanTransition({ from: "REQUESTED", action: "confirmReturn", actor })).toEqual({
        ok: false,
        error: "invalid_transition",
      });
    }
  });
});

describe("terminal states", () => {
  it.each([
    ["RETURNED", true],
    ["DECLINED", true],
    ["CANCELLED", true],
    ["REQUESTED", false],
    ["APPROVED", false],
    ["PICKED_UP", false],
  ] as const)("isTerminalLoanState(%s) is %s", (state, terminal) => {
    expect(isTerminalLoanState(state)).toBe(terminal);
  });

  const terminalCases = (["RETURNED", "DECLINED", "CANCELLED"] as const).flatMap((from) =>
    ACTIONS.flatMap((action) => ACTORS.map((actor) => [from, action, actor] as const)),
  );

  it.each(terminalCases)("no action leaves %s: %s by the %s is rejected", (from, action, actor) => {
    expect(decideLoanTransition({ from, action, actor })).toEqual({ ok: false, error: "invalid_transition" });
  });
});

describe("happy path", () => {
  it("REQUESTED → approve → confirmPickup → confirmReturn ends at RETURNED", () => {
    const steps: readonly [LoanAction, LoanActor][] = [
      ["approve", "lender"],
      ["confirmPickup", "lender"],
      ["confirmReturn", "lender"],
    ];
    let state: LoanState = "REQUESTED";
    for (const [action, actor] of steps) {
      const result = decideLoanTransition({ from: state, action, actor });
      if (!result.ok) {
        throw new Error(`step ${action} by ${actor} from ${state} was rejected: ${result.error}`);
      }
      state = result.to;
    }
    expect(state).toBe("RETURNED");
  });
});
