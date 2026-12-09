import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { requestLoanAction, type RequestLoanState } from "@/app/(app)/c/[communityId]/loan-requests/actions";
import { LOAN_REQUEST_MESSAGES } from "@/lib/validation/loan-request";
import type { CommunityAccessResult } from "@/server/auth/guards";
import type { CreateLoanRequestResult } from "@/server/dal/loan-requests";
import type { DayRange } from "@/server/domain/booking";

const { getCommunityAccessMock, createMock, refreshMock } = vi.hoisted(() => ({
  getCommunityAccessMock: vi.fn<
    (input: { params: unknown; level: "member" | "admin"; callbackPath: string }) => Promise<{
      user: { id: string; name: string | null; image: string | null };
      access: CommunityAccessResult;
    }>
  >(),
  createMock: vi.fn<
    (user: { id: string }, input: { communityId: string; itemId: string; range: DayRange }) => Promise<CreateLoanRequestResult>
  >(),
  refreshMock: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth/community-access", () => ({ getCommunityAccess: getCommunityAccessMock }));
vi.mock("@/server/dal/loan-requests", () => ({
  createLoanRequest: createMock,
  approveLoanRequest: vi.fn(),
  declineLoanRequest: vi.fn(),
}));
vi.mock("next/cache", () => ({ refresh: refreshMock }));

const SESSION_USER = { id: "session-user-id", name: "Borrower", image: null };
const COMMUNITY_ID = "clx0community0001";
/** What the guard returns after validating; used to show the action trusts it, not the form. */
const AUTHORIZED_COMMUNITY_ID = "clx0authorized001";
const ITEM_ID = "clx0item000000001";
const ALLOW = { decision: "allow", communityId: AUTHORIZED_COMMUNITY_ID } as const;
const IDLE: RequestLoanState = { status: "idle" };

const REQUEST_FAILED = { status: "error", message: "We couldn't send that request. Refresh the page and try again." };
const FIX_FIELDS = "Please fix the highlighted fields.";
const OWN_ITEM = { status: "error", message: "You can't borrow your own item." };
const UNAVAILABLE = { status: "error", message: "Those dates aren't available. Choose different dates." };

/** A `@db.Date` value: the given calendar day at UTC midnight. */
function day(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

function form(fields: Record<string, string | Blob>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.append(name, value);
  return data;
}

function requestForm(overrides: Record<string, string | Blob> = {}): FormData {
  return form({ communityId: COMMUNITY_ID, itemId: ITEM_ID, startDate: "2026-12-01", endDate: "2026-12-03", ...overrides });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-27T12:00:00.000Z"));
  getCommunityAccessMock.mockReset();
  createMock.mockReset();
  refreshMock.mockReset();
  getCommunityAccessMock.mockResolvedValue({ user: SESSION_USER, access: ALLOW });
  createMock.mockResolvedValue({ id: "clx0request000001" });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("requestLoanAction", () => {
  it("checks the session and membership first, letting the sign-in redirect propagate", async () => {
    const redirect = new Error("NEXT_REDIRECT:/sign-in?callbackUrl=%2Fcommunities");
    getCommunityAccessMock.mockRejectedValue(redirect);

    await expect(requestLoanAction(IDLE, requestForm())).rejects.toBe(redirect);
    expect(createMock).not.toHaveBeenCalled();
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("passes only the form's communityId to the guard, at member level, returning to /communities", async () => {
    await expect(requestLoanAction(IDLE, requestForm({ userId: "attacker", role: "ADMIN" }))).resolves.toEqual({
      status: "requested",
    });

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

    await expect(requestLoanAction(IDLE, requestForm())).resolves.toEqual(REQUEST_FAILED);
    expect(createMock).not.toHaveBeenCalled();
  });

  it.each<[string, Record<string, string | Blob>, string[]]>([
    ["a missing item ID", {}, ["itemId"]],
    ["an empty item ID", { itemId: "" }, []],
    ["an item ID longer than 64 characters", { itemId: "i".repeat(65) }, []],
    ["a path traversal attempt", { itemId: "../admin" }, []],
    ["a file upload as the item ID", { itemId: new Blob([ITEM_ID]) }, []],
  ])("returns the generic error for %s without touching data", async (_label, overrides, omit) => {
    const data = requestForm(overrides);
    for (const name of omit) data.delete(name);

    await expect(requestLoanAction(IDLE, data)).resolves.toEqual(REQUEST_FAILED);
    expect(createMock).not.toHaveBeenCalled();
  });

  it("returns a field error for a start date in the past, without touching data", async () => {
    await expect(requestLoanAction(IDLE, requestForm({ startDate: "2026-11-26" }))).resolves.toEqual({
      status: "error",
      message: FIX_FIELDS,
      fieldErrors: { startDate: LOAN_REQUEST_MESSAGES.startDatePast },
    });
    expect(createMock).not.toHaveBeenCalled();
  });

  it("returns a field error for an end date before the start date, without touching data", async () => {
    await expect(
      requestLoanAction(IDLE, requestForm({ startDate: "2026-12-05", endDate: "2026-12-04" })),
    ).resolves.toEqual({
      status: "error",
      message: FIX_FIELDS,
      fieldErrors: { endDate: LOAN_REQUEST_MESSAGES.endDateBeforeStart },
    });
    expect(createMock).not.toHaveBeenCalled();
  });

  it("returns field errors for both missing dates, without touching data", async () => {
    const data = requestForm();
    data.delete("startDate");
    data.delete("endDate");

    await expect(requestLoanAction(IDLE, data)).resolves.toEqual({
      status: "error",
      message: FIX_FIELDS,
      fieldErrors: {
        startDate: LOAN_REQUEST_MESSAGES.startDateInvalid,
        endDate: LOAN_REQUEST_MESSAGES.endDateInvalid,
      },
    });
    expect(createMock).not.toHaveBeenCalled();
  });

  it("requests as the session user in the guard-authorized community, ignoring client-supplied identity and state", async () => {
    await expect(
      requestLoanAction(
        IDLE,
        requestForm({ borrowerId: "victim", userId: "attacker", ownerId: "attacker", lenderId: "attacker", status: "APPROVED" }),
      ),
    ).resolves.toEqual({ status: "requested" });

    expect(createMock).toHaveBeenCalledTimes(1);
    expect(createMock).toHaveBeenCalledWith(
      { id: SESSION_USER.id },
      {
        communityId: AUTHORIZED_COMMUNITY_ID,
        itemId: ITEM_ID,
        range: { startDate: day("2026-12-01"), endDate: day("2026-12-03") },
      },
    );
  });

  it("accepts a single-day request for today (inclusive calendar dates)", async () => {
    await expect(
      requestLoanAction(IDLE, requestForm({ startDate: "2026-11-27", endDate: "2026-11-27" })),
    ).resolves.toEqual({ status: "requested" });

    expect(createMock).toHaveBeenCalledWith(
      { id: SESSION_USER.id },
      expect.objectContaining({ range: { startDate: day("2026-11-27"), endDate: day("2026-11-27") } }),
    );
  });

  it("refreshes once after a successful request", async () => {
    await expect(requestLoanAction(IDLE, requestForm())).resolves.toEqual({ status: "requested" });
    expect(refreshMock).toHaveBeenCalledTimes(1);
  });

  it("explains that users can't borrow their own item, without refreshing (AC4)", async () => {
    createMock.mockResolvedValue("own_item");

    await expect(requestLoanAction(IDLE, requestForm())).resolves.toEqual(OWN_ITEM);
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("explains that the dates aren't available, without refreshing (AC1)", async () => {
    createMock.mockResolvedValue("unavailable");

    await expect(requestLoanAction(IDLE, requestForm())).resolves.toEqual(UNAVAILABLE);
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("returns the generic error when the item isn't found or visible", async () => {
    createMock.mockResolvedValue("not_found");

    await expect(requestLoanAction(IDLE, requestForm())).resolves.toEqual(REQUEST_FAILED);
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("returns the generic error, without internal details, when the data layer throws", async () => {
    createMock.mockRejectedValue(new Error('P2028 Transaction API error: connection "postgresql://secret@db" timed out'));

    const result = await requestLoanAction(IDLE, requestForm());

    expect(result).toEqual(REQUEST_FAILED);
    expect(JSON.stringify(result)).not.toMatch(/P2028|postgresql|secret/);
    expect(refreshMock).not.toHaveBeenCalled();
  });
});
