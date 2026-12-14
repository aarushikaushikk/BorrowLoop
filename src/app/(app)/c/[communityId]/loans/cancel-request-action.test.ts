import { beforeEach, describe, expect, it, vi } from "vitest";
import { cancelRequestAction, type LoanActionState } from "@/app/(app)/c/[communityId]/loans/actions";
import type { CommunityAccessResult } from "@/server/auth/guards";
import type { TransitionLoanResult } from "@/server/dal/loans";

const { getCommunityAccessMock, cancelLoanRequestMock, refreshMock } = vi.hoisted(() => ({
  getCommunityAccessMock: vi.fn<
    (input: { params: unknown; level: "member" | "admin"; callbackPath: string }) => Promise<{
      user: { id: string; name: string | null; image: string | null };
      access: CommunityAccessResult;
    }>
  >(),
  cancelLoanRequestMock: vi.fn<
    (user: { id: string }, input: { communityId: string; requestId: string }) => Promise<TransitionLoanResult>
  >(),
  refreshMock: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth/community-access", () => ({ getCommunityAccess: getCommunityAccessMock }));
vi.mock("@/server/dal/loans", () => ({ cancelLoanRequest: cancelLoanRequestMock }));
vi.mock("next/cache", () => ({ refresh: refreshMock }));

// US-6 (#12) AC1: Requested → Cancelled. The borrower cancels their own
// pending request; the data layer decides whether they may.

const SESSION_USER = { id: "session-user-id", name: "Bob", image: null };
const COMMUNITY_ID = "clx0community0001";
const AUTHORIZED_COMMUNITY_ID = "clx0authorized001";
const REQUEST_ID = "clx0request000001";
const ALLOW = { decision: "allow", communityId: AUTHORIZED_COMMUNITY_ID } as const;
const IDLE: LoanActionState = { status: "idle" };
const FAILED: LoanActionState = {
  status: "error",
  message: "We couldn't cancel that request. Refresh the page and try again.",
};

function requestForm(overrides: Record<string, string | Blob> = {}): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries({ communityId: COMMUNITY_ID, requestId: REQUEST_ID, ...overrides })) {
    data.append(name, value);
  }
  return data;
}

beforeEach(() => {
  getCommunityAccessMock.mockReset();
  cancelLoanRequestMock.mockReset();
  refreshMock.mockReset();
  getCommunityAccessMock.mockResolvedValue({ user: SESSION_USER, access: ALLOW });
  cancelLoanRequestMock.mockResolvedValue("ok");
});

describe("cancelRequestAction", () => {
  it("checks the session and membership first, letting the sign-in redirect propagate", async () => {
    const redirect = new Error("NEXT_REDIRECT:/sign-in?callbackUrl=%2Fcommunities");
    getCommunityAccessMock.mockRejectedValue(redirect);

    await expect(cancelRequestAction(IDLE, requestForm())).rejects.toBe(redirect);
    expect(cancelLoanRequestMock).not.toHaveBeenCalled();
  });

  it("passes only the form's communityId to the guard, at member level, returning to /communities", async () => {
    await cancelRequestAction(IDLE, requestForm());

    expect(getCommunityAccessMock).toHaveBeenCalledWith({
      params: { communityId: COMMUNITY_ID },
      level: "member",
      callbackPath: "/communities",
    });
  });

  it.each<CommunityAccessResult>([{ decision: "not_found" }, { decision: "forbidden" }])(
    "returns the generic error without touching the request when access is %o",
    async (access) => {
      getCommunityAccessMock.mockResolvedValue({ user: SESSION_USER, access });

      await expect(cancelRequestAction(IDLE, requestForm())).resolves.toEqual(FAILED);
      expect(cancelLoanRequestMock).not.toHaveBeenCalled();
    },
  );

  it.each<[string, Record<string, string | Blob>]>([
    ["a missing request ID", { requestId: "" }],
    ["an unsafe request ID", { requestId: "../request" }],
    ["a File as the request ID", { requestId: new Blob(["x"]) }],
    ["a client-supplied borrowerId", { borrowerId: "victim" }],
    ["a client-supplied status", { status: "CANCELLED" }],
  ])("rejects %s without touching the request", async (_label, overrides) => {
    await expect(cancelRequestAction(IDLE, requestForm(overrides))).resolves.toEqual(FAILED);
    expect(cancelLoanRequestMock).not.toHaveBeenCalled();
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("cancels as the session user in the authorized community, then refreshes once", async () => {
    await expect(cancelRequestAction(IDLE, requestForm())).resolves.toEqual({ status: "done" });

    expect(cancelLoanRequestMock).toHaveBeenCalledTimes(1);
    const [user, input] = cancelLoanRequestMock.mock.calls[0] ?? [];
    expect(user).toEqual({ id: SESSION_USER.id });
    expect(input).toEqual({ communityId: AUTHORIZED_COMMUNITY_ID, requestId: REQUEST_ID });
    expect(refreshMock).toHaveBeenCalledTimes(1);
  });

  it.each<TransitionLoanResult>(["not_found", "not_allowed"])(
    "returns the generic error and doesn't refresh when the data layer says %s",
    async (result) => {
      cancelLoanRequestMock.mockResolvedValue(result);

      await expect(cancelRequestAction(IDLE, requestForm())).resolves.toEqual(FAILED);
      expect(refreshMock).not.toHaveBeenCalled();
    },
  );

  it("returns the generic error, with no internal details, when the data layer throws", async () => {
    cancelLoanRequestMock.mockRejectedValue(new Error("PrismaClientKnownRequestError: secret detail"));

    const result = await cancelRequestAction(IDLE, requestForm());

    expect(result).toEqual(FAILED);
    expect(JSON.stringify(result)).not.toContain("Prisma");
    expect(refreshMock).not.toHaveBeenCalled();
  });
});
