import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  closeOpenRequestAction,
  postOpenRequestAction,
  type CloseOpenRequestState,
  type PostOpenRequestState,
} from "@/app/(app)/c/[communityId]/search/actions";
import { OPEN_REQUEST_MESSAGES } from "@/lib/validation/search";
import type { CommunityAccessResult } from "@/server/auth/guards";
import type { CreateOpenRequestInput } from "@/server/dal/open-requests";
import { form } from "@/test/form-data";

const { getCommunityAccessMock, createMock, closeMock, refreshMock } = vi.hoisted(() => ({
  getCommunityAccessMock: vi.fn<
    (input: { params: unknown; level: "member" | "admin"; callbackPath: string }) => Promise<{
      user: { id: string; name: string | null; image: string | null };
      access: CommunityAccessResult;
    }>
  >(),
  createMock: vi.fn<(user: { id: string }, input: CreateOpenRequestInput) => Promise<{ id: string } | "not_found">>(),
  closeMock:
    vi.fn<
      (user: { id: string }, input: { communityId: string; openRequestId: string }) => Promise<"closed" | "not_found">
    >(),
  refreshMock: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth/community-access", () => ({ getCommunityAccess: getCommunityAccessMock }));
vi.mock("@/server/dal/open-requests", () => ({
  createOpenRequest: createMock,
  closeOpenRequest: closeMock,
  listOpenRequests: vi.fn(),
}));
vi.mock("next/cache", () => ({ refresh: refreshMock }));

// US-4 AC3 (#10): posting and closing open requests. Server Actions are public
// POST endpoints, so each one authenticates, validates and authorizes itself.

const SESSION_USER = { id: "session-user-id", name: "Bob", image: null };
const COMMUNITY_ID = "clx0community0001";
/** What the guard returns after validating; the action must trust it, not the form. */
const AUTHORIZED_COMMUNITY_ID = "clx0authorized001";
const OPEN_REQUEST_ID = "clx0openrequest01";
const ALLOW = { decision: "allow", communityId: AUTHORIZED_COMMUNITY_ID } as const;
const POST_IDLE: PostOpenRequestState = { status: "idle" };
const CLOSE_IDLE: CloseOpenRequestState = { status: "idle" };

const POST_FAILED = { status: "error", message: "We couldn't post that request. Refresh the page and try again." };
const CLOSE_FAILED = { status: "error", message: "We couldn't close that request. Refresh the page and try again." };

function day(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

function postForm(overrides: Record<string, string> = {}): FormData {
  return form({ communityId: COMMUNITY_ID, description: "A tent for two", startDate: "", endDate: "", ...overrides });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-14T12:00:00.000Z"));
  getCommunityAccessMock.mockReset();
  createMock.mockReset();
  closeMock.mockReset();
  refreshMock.mockReset();
  getCommunityAccessMock.mockResolvedValue({ user: SESSION_USER, access: ALLOW });
  createMock.mockResolvedValue({ id: OPEN_REQUEST_ID });
  closeMock.mockResolvedValue("closed");
});

afterEach(() => {
  vi.useRealTimers();
});

describe("postOpenRequestAction", () => {
  it("checks the session and membership first, letting the sign-in redirect propagate", async () => {
    const redirect = new Error("NEXT_REDIRECT:/sign-in?callbackUrl=%2Fcommunities");
    getCommunityAccessMock.mockRejectedValue(redirect);

    await expect(postOpenRequestAction(POST_IDLE, postForm())).rejects.toBe(redirect);
    expect(createMock).not.toHaveBeenCalled();
  });

  it("passes only the form's communityId to the guard, at member level", async () => {
    await postOpenRequestAction(POST_IDLE, postForm());

    expect(getCommunityAccessMock).toHaveBeenCalledWith({
      params: { communityId: COMMUNITY_ID },
      level: "member",
      callbackPath: "/communities",
    });
  });

  it("returns the generic error for a non-member, without writing", async () => {
    getCommunityAccessMock.mockResolvedValue({ user: SESSION_USER, access: { decision: "not_found" } });

    await expect(postOpenRequestAction(POST_IDLE, postForm())).resolves.toStrictEqual(POST_FAILED);
    expect(createMock).not.toHaveBeenCalled();
  });

  it("returns field errors for an invalid description, without writing", async () => {
    await expect(postOpenRequestAction(POST_IDLE, postForm({ description: "  " }))).resolves.toStrictEqual({
      status: "error",
      message: "Please fix the highlighted fields.",
      fieldErrors: { description: OPEN_REQUEST_MESSAGES.descriptionRequired },
    });
    expect(createMock).not.toHaveBeenCalled();
  });

  it("posts for the session user in the authorized community, ignoring client-supplied IDs", async () => {
    const tampered = postForm({ requesterId: "attacker", userId: "attacker", status: "CLOSED" });

    await expect(postOpenRequestAction(POST_IDLE, tampered)).resolves.toStrictEqual({ status: "posted" });

    expect(createMock).toHaveBeenCalledWith(
      { id: SESSION_USER.id },
      { communityId: AUTHORIZED_COMMUNITY_ID, description: "A tent for two", range: null },
    );
    expect(refreshMock).toHaveBeenCalledTimes(1);
  });

  it("passes the dates as @db.Date values", async () => {
    await postOpenRequestAction(POST_IDLE, postForm({ startDate: "2026-12-19", endDate: "2026-12-20" }));

    expect(createMock.mock.calls[0]?.[1]?.range).toStrictEqual({
      startDate: day("2026-12-19"),
      endDate: day("2026-12-20"),
    });
  });

  it("returns the generic error when the data layer says not_found or throws, and doesn't refresh", async () => {
    createMock.mockResolvedValueOnce("not_found");
    createMock.mockRejectedValueOnce(new Error("connection refused at 10.0.0.1"));

    await expect(postOpenRequestAction(POST_IDLE, postForm())).resolves.toStrictEqual(POST_FAILED);
    await expect(postOpenRequestAction(POST_IDLE, postForm())).resolves.toStrictEqual(POST_FAILED);
    expect(refreshMock).not.toHaveBeenCalled();
  });
});

describe("closeOpenRequestAction", () => {
  function closeForm(overrides: Record<string, string> = {}): FormData {
    return form({ communityId: COMMUNITY_ID, openRequestId: OPEN_REQUEST_ID, ...overrides });
  }

  it("lets the sign-in redirect propagate", async () => {
    const redirect = new Error("NEXT_REDIRECT:/sign-in");
    getCommunityAccessMock.mockRejectedValue(redirect);

    await expect(closeOpenRequestAction(CLOSE_IDLE, closeForm())).rejects.toBe(redirect);
    expect(closeMock).not.toHaveBeenCalled();
  });

  it("closes for the session user in the authorized community, then refreshes", async () => {
    await expect(closeOpenRequestAction(CLOSE_IDLE, closeForm({ requesterId: "attacker" }))).resolves.toStrictEqual({
      status: "closed",
    });

    expect(closeMock).toHaveBeenCalledWith(
      { id: SESSION_USER.id },
      { communityId: AUTHORIZED_COMMUNITY_ID, openRequestId: OPEN_REQUEST_ID },
    );
    expect(refreshMock).toHaveBeenCalledTimes(1);
  });

  it("returns the generic error for a non-member or an invalid ID, without writing", async () => {
    await expect(closeOpenRequestAction(CLOSE_IDLE, closeForm({ openRequestId: "not an id!" }))).resolves.toStrictEqual(
      CLOSE_FAILED,
    );
    getCommunityAccessMock.mockResolvedValue({ user: SESSION_USER, access: { decision: "not_found" } });
    await expect(closeOpenRequestAction(CLOSE_IDLE, closeForm())).resolves.toStrictEqual(CLOSE_FAILED);
    expect(closeMock).not.toHaveBeenCalled();
  });

  it("returns the generic error when someone else's request matched nothing", async () => {
    closeMock.mockResolvedValue("not_found");

    await expect(closeOpenRequestAction(CLOSE_IDLE, closeForm())).resolves.toStrictEqual(CLOSE_FAILED);
    expect(refreshMock).not.toHaveBeenCalled();
  });
});
