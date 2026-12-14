import { beforeEach, describe, expect, it, vi } from "vitest";
import { rateLoanAction, type LoanActionState } from "@/app/(app)/c/[communityId]/loans/actions";
import type { CommunityAccessResult } from "@/server/auth/guards";
import type { RateLoanResult } from "@/server/dal/ratings";

const { getCommunityAccessMock, rateLoanMock, refreshMock } = vi.hoisted(() => ({
  getCommunityAccessMock: vi.fn<
    (input: { params: unknown; level: "member" | "admin"; callbackPath: string }) => Promise<{
      user: { id: string; name: string | null; image: string | null };
      access: CommunityAccessResult;
    }>
  >(),
  rateLoanMock:
    vi.fn<
      (user: { id: string }, input: { communityId: string; loanId: string; score: number }) => Promise<RateLoanResult>
    >(),
  refreshMock: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth/community-access", () => ({ getCommunityAccess: getCommunityAccessMock }));
vi.mock("@/server/dal/loans", () => ({}));
vi.mock("@/server/dal/ratings", () => ({ rateLoan: rateLoanMock }));
vi.mock("next/cache", () => ({ refresh: refreshMock }));

// US-7 (#20) AC1: a participant rates the other person once, after Returned.
// Server Actions are public POST endpoints, so the action authenticates,
// validates, and leaves the decision to the data layer.

const SESSION_USER = { id: "session-user-id", name: "Bob", image: null };
const COMMUNITY_ID = "clx0community0001";
/** What the guard returns after validating; shows the action trusts it, not the form. */
const AUTHORIZED_COMMUNITY_ID = "clx0authorized001";
const LOAN_ID = "clx0loan000000001";
const ALLOW = { decision: "allow", communityId: AUTHORIZED_COMMUNITY_ID } as const;
const IDLE: LoanActionState = { status: "idle" };
const FAILED: LoanActionState = {
  status: "error",
  message: "We couldn't save your rating. Refresh the page and try again.",
};
const ALREADY_RATED: LoanActionState = { status: "error", message: "You've already rated this loan." };

function rateForm(overrides: Record<string, string | Blob> = {}): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries({
    communityId: COMMUNITY_ID,
    loanId: LOAN_ID,
    score: "4",
    ...overrides,
  })) {
    data.append(name, value);
  }
  return data;
}

beforeEach(() => {
  getCommunityAccessMock.mockReset();
  rateLoanMock.mockReset();
  refreshMock.mockReset();
  getCommunityAccessMock.mockResolvedValue({ user: SESSION_USER, access: ALLOW });
  rateLoanMock.mockResolvedValue("ok");
});

describe("rateLoanAction access", () => {
  it("checks the session and membership first, letting the sign-in redirect propagate", async () => {
    const redirect = new Error("NEXT_REDIRECT:/sign-in?callbackUrl=%2Fcommunities");
    getCommunityAccessMock.mockRejectedValue(redirect);

    await expect(rateLoanAction(IDLE, rateForm())).rejects.toBe(redirect);
    expect(rateLoanMock).not.toHaveBeenCalled();
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("passes only the form's communityId to the guard, at member level, returning to /communities", async () => {
    await rateLoanAction(IDLE, rateForm());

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
  ])("returns the generic error without rating when the guard says %s", async (_label, access) => {
    getCommunityAccessMock.mockResolvedValue({ user: SESSION_USER, access });

    await expect(rateLoanAction(IDLE, rateForm())).resolves.toEqual(FAILED);
    expect(rateLoanMock).not.toHaveBeenCalled();
    expect(refreshMock).not.toHaveBeenCalled();
  });
});

describe("rateLoanAction validation", () => {
  it.each<[string, Record<string, string | Blob>]>([
    ["a missing loan ID", { loanId: "" }],
    ["an unsafe loan ID", { loanId: "../loan" }],
    ["a score of 0", { score: "0" }],
    ["a score of 6", { score: "6" }],
    ["a decimal score", { score: "4.5" }],
    ["an empty score", { score: "" }],
    ["a File as the score", { score: new Blob(["4"]) }],
    ["a client-supplied raterId", { raterId: "attacker" }],
    ["a client-supplied rateeId", { rateeId: "victim" }],
    ["a client-supplied comment", { comment: "great" }],
    ["a client-supplied status", { status: "RETURNED" }],
  ])("rejects %s without rating", async (_label, overrides) => {
    await expect(rateLoanAction(IDLE, rateForm(overrides))).resolves.toEqual(FAILED);
    expect(rateLoanMock).not.toHaveBeenCalled();
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("rejects a form with no score at all", async () => {
    const data = new FormData();
    data.append("communityId", COMMUNITY_ID);
    data.append("loanId", LOAN_ID);

    await expect(rateLoanAction(IDLE, data)).resolves.toEqual(FAILED);
    expect(rateLoanMock).not.toHaveBeenCalled();
  });
});

describe("rateLoanAction result", () => {
  it("rates as the session user, in the authorized community, with the numeric score", async () => {
    await expect(rateLoanAction(IDLE, rateForm({ score: "5" }))).resolves.toEqual({ status: "done" });

    expect(rateLoanMock).toHaveBeenCalledTimes(1);
    const [user, input] = rateLoanMock.mock.calls[0] ?? [];
    expect(user).toEqual({ id: SESSION_USER.id });
    expect(input).toEqual({ communityId: AUTHORIZED_COMMUNITY_ID, loanId: LOAN_ID, score: 5 });
  });

  it("refreshes the page once after success", async () => {
    await rateLoanAction(IDLE, rateForm());

    expect(refreshMock).toHaveBeenCalledTimes(1);
  });

  it("tells the user when they've already rated the loan, without refreshing", async () => {
    rateLoanMock.mockResolvedValue("already_rated");

    await expect(rateLoanAction(IDLE, rateForm())).resolves.toEqual(ALREADY_RATED);
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it.each<RateLoanResult>(["not_found", "not_allowed"])(
    "returns the generic error and doesn't refresh when the data layer says %s",
    async (result) => {
      rateLoanMock.mockResolvedValue(result);

      await expect(rateLoanAction(IDLE, rateForm())).resolves.toEqual(FAILED);
      expect(refreshMock).not.toHaveBeenCalled();
    },
  );

  it("returns the generic error, with no internal details, when the data layer throws", async () => {
    rateLoanMock.mockRejectedValue(new Error('PrismaClientKnownRequestError: relation "Rating" secret detail'));

    const result = await rateLoanAction(IDLE, rateForm());

    expect(result).toEqual(FAILED);
    expect(JSON.stringify(result)).not.toContain("Prisma");
    expect(refreshMock).not.toHaveBeenCalled();
  });
});
