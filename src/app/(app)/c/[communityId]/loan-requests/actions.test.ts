import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  approveLoanRequestAction,
  declineLoanRequestAction,
  type ApproveLoanRequestState,
  type DeclineLoanRequestState,
} from "@/app/(app)/c/[communityId]/loan-requests/actions";
import type { CommunityAccessResult } from "@/server/auth/guards";
import type { ApproveLoanRequestResult, DeclineLoanRequestResult } from "@/server/dal/loan-requests";
import {
  incompleteNoopLoanRequestNotifier,
  prismaLoanRequestNotifier,
  type LoanRequestNotifier,
} from "@/server/notifications/loan-request-notifier";

const { getCommunityAccessMock, approveMock, declineMock, refreshMock } = vi.hoisted(() => ({
  getCommunityAccessMock: vi.fn<
    (input: { params: unknown; level: "member" | "admin"; callbackPath: string }) => Promise<{
      user: { id: string; name: string | null; image: string | null };
      access: CommunityAccessResult;
    }>
  >(),
  approveMock: vi.fn<
    (user: { id: string }, input: { communityId: string; requestId: string }) => Promise<ApproveLoanRequestResult>
  >(),
  declineMock: vi.fn<
    (
      user: { id: string },
      input: { communityId: string; requestId: string },
      notifier: LoanRequestNotifier,
    ) => Promise<DeclineLoanRequestResult>
  >(),
  refreshMock: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth/community-access", () => ({ getCommunityAccess: getCommunityAccessMock }));
vi.mock("@/server/dal/loan-requests", () => ({
  approveLoanRequest: approveMock,
  declineLoanRequest: declineMock,
}));
vi.mock("next/cache", () => ({ refresh: refreshMock }));

const SESSION_USER = { id: "session-user-id", name: "Lender", image: null };
const COMMUNITY_ID = "clx0community0001";
/** What the guard returns after validating; used to show the action trusts it, not the form. */
const AUTHORIZED_COMMUNITY_ID = "clx0authorized001";
const REQUEST_ID = "clx0request000001";
const ALLOW = { decision: "allow", communityId: AUTHORIZED_COMMUNITY_ID } as const;

const APPROVE_FAILED = "We couldn't approve that request. Refresh the page and try again.";
const APPROVE_UNAVAILABLE = "Those dates are no longer available, so this request can't be approved.";
const DECLINE_FAILED = "We couldn't decline that request. Refresh the page and try again.";

const APPROVE_IDLE: ApproveLoanRequestState = { status: "idle" };
const DECLINE_IDLE: DeclineLoanRequestState = { status: "idle" };

function form(fields: Record<string, string | Blob>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.append(name, value);
  return data;
}

function reviewForm(overrides: Record<string, string | Blob> = {}): FormData {
  return form({ communityId: COMMUNITY_ID, requestId: REQUEST_ID, ...overrides });
}

beforeEach(() => {
  getCommunityAccessMock.mockReset();
  approveMock.mockReset();
  declineMock.mockReset();
  refreshMock.mockReset();
  getCommunityAccessMock.mockResolvedValue({ user: SESSION_USER, access: ALLOW });
  approveMock.mockResolvedValue("approved");
  declineMock.mockResolvedValue("declined");
});

/** Behaviour both actions share, run once per action. */
const CASES = [
  {
    name: "approveLoanRequestAction",
    run: (data: FormData) => approveLoanRequestAction(APPROVE_IDLE, data),
    success: { status: "approved" },
    failed: { status: "error", message: APPROVE_FAILED },
    dalCalls: () => approveMock.mock.calls,
    resolveDal: (value: "not_found") => approveMock.mockResolvedValue(value),
    rejectDal: (error: Error) => approveMock.mockRejectedValue(error),
  },
  {
    name: "declineLoanRequestAction",
    run: (data: FormData) => declineLoanRequestAction(DECLINE_IDLE, data),
    success: { status: "declined" },
    failed: { status: "error", message: DECLINE_FAILED },
    dalCalls: () => declineMock.mock.calls,
    resolveDal: (value: "not_found") => declineMock.mockResolvedValue(value),
    rejectDal: (error: Error) => declineMock.mockRejectedValue(error),
  },
] as const;

describe.each(CASES)("$name", ({ run, success, failed, dalCalls, resolveDal, rejectDal }) => {
  it("checks the session and membership first, letting the sign-in redirect propagate", async () => {
    const redirect = new Error("NEXT_REDIRECT:/sign-in?callbackUrl=%2Fcommunities");
    getCommunityAccessMock.mockRejectedValue(redirect);

    await expect(run(reviewForm())).rejects.toBe(redirect);
    expect(dalCalls()).toHaveLength(0);
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("passes only the form's communityId to the guard, at member level, returning to /communities", async () => {
    await expect(run(reviewForm({ userId: "attacker", role: "ADMIN" }))).resolves.toEqual(success);

    expect(getCommunityAccessMock).toHaveBeenCalledTimes(1);
    expect(getCommunityAccessMock).toHaveBeenCalledWith({
      params: { communityId: COMMUNITY_ID },
      level: "member",
      callbackPath: "/communities",
    });
  });

  it.each([
    ["not_found", { decision: "not_found" } as const],
    ["forbidden", { decision: "forbidden" } as const],
  ])("returns the generic error without touching data when access is %s", async (_label, access) => {
    getCommunityAccessMock.mockResolvedValue({ user: SESSION_USER, access });

    await expect(run(reviewForm())).resolves.toEqual(failed);
    expect(dalCalls()).toHaveLength(0);
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it.each<[string, Record<string, string | Blob>, string[]]>([
    ["a missing request ID", {}, ["requestId"]],
    ["an empty request ID", { requestId: "" }, []],
    ["a request ID longer than 64 characters", { requestId: "r".repeat(65) }, []],
    ["a path traversal attempt", { requestId: "../other" }, []],
    ["a file upload as the request ID", { requestId: new Blob([REQUEST_ID]) }, []],
  ])("returns the generic error for %s without touching data", async (_label, overrides, omit) => {
    const data = reviewForm(overrides);
    for (const name of omit) data.delete(name);

    await expect(run(data)).resolves.toEqual(failed);
    expect(dalCalls()).toHaveLength(0);
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("acts as the session user in the guard-authorized community, ignoring client-supplied identity and state", async () => {
    await expect(
      run(
        reviewForm({
          userId: "attacker",
          lenderId: "attacker",
          borrowerId: "victim",
          status: "APPROVED",
          startDate: "2030-01-01",
          endDate: "2030-12-31",
          recipientId: "attacker",
        }),
      ),
    ).resolves.toEqual(success);

    expect(dalCalls()).toHaveLength(1);
    const [user, input] = dalCalls()[0];
    expect(user).toEqual({ id: SESSION_USER.id });
    expect(input).toEqual({ communityId: AUTHORIZED_COMMUNITY_ID, requestId: REQUEST_ID });
  });

  it("refreshes once after success", async () => {
    await expect(run(reviewForm())).resolves.toEqual(success);
    expect(refreshMock).toHaveBeenCalledTimes(1);
  });

  it("returns the generic error and doesn't refresh when the request isn't found or isn't pending", async () => {
    resolveDal("not_found");

    await expect(run(reviewForm())).resolves.toEqual(failed);
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("returns the generic error, without internal details, when the data layer throws", async () => {
    rejectDal(new Error('P2028 Transaction API error: connection "postgresql://secret@db" timed out'));

    const result = await run(reviewForm());

    expect(result).toEqual(failed);
    expect(JSON.stringify(result)).not.toMatch(/P2028|postgresql|secret/);
    expect(refreshMock).not.toHaveBeenCalled();
  });
});

describe("approveLoanRequestAction only", () => {
  it("explains that the dates are no longer available, without refreshing", async () => {
    approveMock.mockResolvedValue("unavailable");

    await expect(approveLoanRequestAction(APPROVE_IDLE, reviewForm())).resolves.toEqual({
      status: "error",
      message: APPROVE_UNAVAILABLE,
    });
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("never declines", async () => {
    await approveLoanRequestAction(APPROVE_IDLE, reviewForm());
    expect(declineMock).not.toHaveBeenCalled();
    expect(approveMock).toHaveBeenCalledTimes(1);
  });
});

describe("declineLoanRequestAction only", () => {
  it("passes the server-chosen notifier to the data layer, whatever the form says", async () => {
    await expect(
      declineLoanRequestAction(DECLINE_IDLE, reviewForm({ notifier: "attacker", recipientId: "attacker" })),
    ).resolves.toEqual({ status: "declined" });

    expect(declineMock).toHaveBeenCalledTimes(1);
    // AC3: the in-app notifier that writes the borrower's Notification row.
    expect(declineMock.mock.calls[0][2]).toBe(prismaLoanRequestNotifier);
    expect(declineMock.mock.calls[0][2]).not.toBe(incompleteNoopLoanRequestNotifier);
  });

  it("returns the generic error and doesn't refresh when the notifier fails and the decline rolls back", async () => {
    declineMock.mockRejectedValue(new Error("notification store unavailable"));

    await expect(declineLoanRequestAction(DECLINE_IDLE, reviewForm())).resolves.toEqual({
      status: "error",
      message: DECLINE_FAILED,
    });
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("never approves", async () => {
    await declineLoanRequestAction(DECLINE_IDLE, reviewForm());
    expect(approveMock).not.toHaveBeenCalled();
    expect(declineMock).toHaveBeenCalledTimes(1);
  });
});
