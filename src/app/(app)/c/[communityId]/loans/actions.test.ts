import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  cancelLoanAction,
  confirmPickupAction,
  confirmReturnAction,
  type LoanActionState,
} from "@/app/(app)/c/[communityId]/loans/actions";
import type { CommunityAccessResult } from "@/server/auth/guards";
import type { LoanTransitionAction, TransitionLoanResult } from "@/server/dal/loans";

const { getCommunityAccessMock, transitionLoanMock, refreshMock } = vi.hoisted(() => ({
  getCommunityAccessMock: vi.fn<
    (input: { params: unknown; level: "member" | "admin"; callbackPath: string }) => Promise<{
      user: { id: string; name: string | null; image: string | null };
      access: CommunityAccessResult;
    }>
  >(),
  transitionLoanMock: vi.fn<
    (
      user: { id: string },
      input: { communityId: string; loanId: string; action: LoanTransitionAction },
    ) => Promise<TransitionLoanResult>
  >(),
  refreshMock: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth/community-access", () => ({ getCommunityAccess: getCommunityAccessMock }));
vi.mock("@/server/dal/loans", () => ({ transitionLoan: transitionLoanMock }));
vi.mock("next/cache", () => ({ refresh: refreshMock }));

// US-6 (#12) AC1: the lender confirms pickup and return, and the borrower can
// cancel an approved loan. Server Actions are public POST endpoints, so each
// one authenticates, validates and delegates the decision to the data layer.

const SESSION_USER = { id: "session-user-id", name: "Lee", image: null };
const COMMUNITY_ID = "clx0community0001";
/** What the guard returns after validating; shows the action trusts it, not the form. */
const AUTHORIZED_COMMUNITY_ID = "clx0authorized001";
const LOAN_ID = "clx0loan000000001";
const ALLOW = { decision: "allow", communityId: AUTHORIZED_COMMUNITY_ID } as const;
const IDLE: LoanActionState = { status: "idle" };
const FAILED: LoanActionState = {
  status: "error",
  message: "We couldn't update that loan. Refresh the page and try again.",
};

function loanForm(overrides: Record<string, string | Blob> = {}): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries({ communityId: COMMUNITY_ID, loanId: LOAN_ID, ...overrides })) {
    data.append(name, value);
  }
  return data;
}

beforeEach(() => {
  getCommunityAccessMock.mockReset();
  transitionLoanMock.mockReset();
  refreshMock.mockReset();
  getCommunityAccessMock.mockResolvedValue({ user: SESSION_USER, access: ALLOW });
  transitionLoanMock.mockResolvedValue("ok");
});

const CASES = [
  { name: "confirmPickupAction", run: confirmPickupAction, action: "confirmPickup" },
  { name: "confirmReturnAction", run: confirmReturnAction, action: "confirmReturn" },
  { name: "cancelLoanAction", run: cancelLoanAction, action: "cancel" },
] as const;

describe.each(CASES)("$name", ({ run, action }) => {
  it("checks the session and membership first, letting the sign-in redirect propagate", async () => {
    const redirect = new Error("NEXT_REDIRECT:/sign-in?callbackUrl=%2Fcommunities");
    getCommunityAccessMock.mockRejectedValue(redirect);

    await expect(run(IDLE, loanForm())).rejects.toBe(redirect);
    expect(transitionLoanMock).not.toHaveBeenCalled();
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("passes only the form's communityId to the guard, at member level, returning to /communities", async () => {
    await run(IDLE, loanForm());

    expect(getCommunityAccessMock).toHaveBeenCalledTimes(1);
    expect(getCommunityAccessMock).toHaveBeenCalledWith({
      params: { communityId: COMMUNITY_ID },
      level: "member",
      callbackPath: "/communities",
    });
  });

  it.each<[string, CommunityAccessResult]>([
    ["not_found", { decision: "not_found" }],
    ["forbidden", { decision: "forbidden" }],
  ])(
    "returns the generic error without touching the loan when the guard says %s",
    async (_label, access) => {
      getCommunityAccessMock.mockResolvedValue({ user: SESSION_USER, access });

      await expect(run(IDLE, loanForm())).resolves.toEqual(FAILED);
      expect(transitionLoanMock).not.toHaveBeenCalled();
      expect(refreshMock).not.toHaveBeenCalled();
    },
  );

  it.each<[string, Record<string, string | Blob>]>([
    ["a missing loan ID", { loanId: "" }],
    ["an unsafe loan ID", { loanId: "../loan" }],
    ["a File as the loan ID", { loanId: new Blob(["x"]) }],
    ["a client-supplied status", { status: "RETURNED" }],
    ["a client-supplied borrowerId", { borrowerId: "attacker" }],
    ["a client-supplied lenderId", { lenderId: "attacker" }],
  ])("rejects %s without touching the loan", async (_label, overrides) => {
    await expect(run(IDLE, loanForm(overrides))).resolves.toEqual(FAILED);
    expect(transitionLoanMock).not.toHaveBeenCalled();
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it(`asks the data layer for "${action}" as the session user, in the authorized community`, async () => {
    await expect(run(IDLE, loanForm())).resolves.toEqual({ status: "done" });

    expect(transitionLoanMock).toHaveBeenCalledTimes(1);
    const [user, input] = transitionLoanMock.mock.calls[0] ?? [];
    expect(user).toEqual({ id: SESSION_USER.id });
    expect(input).toEqual({ communityId: AUTHORIZED_COMMUNITY_ID, loanId: LOAN_ID, action });
  });

  it("refreshes the page once after success", async () => {
    await run(IDLE, loanForm());

    expect(refreshMock).toHaveBeenCalledTimes(1);
  });

  it.each<TransitionLoanResult>(["not_found", "not_allowed"])(
    "returns the generic error and doesn't refresh when the data layer says %s",
    async (result) => {
      transitionLoanMock.mockResolvedValue(result);

      await expect(run(IDLE, loanForm())).resolves.toEqual(FAILED);
      expect(refreshMock).not.toHaveBeenCalled();
    },
  );

  it("returns the generic error, with no internal details, when the data layer throws", async () => {
    transitionLoanMock.mockRejectedValue(new Error('PrismaClientKnownRequestError: relation "Loan" secret detail'));

    const result = await run(IDLE, loanForm());

    expect(result).toEqual(FAILED);
    expect(JSON.stringify(result)).not.toContain("Prisma");
    expect(refreshMock).not.toHaveBeenCalled();
  });
});
