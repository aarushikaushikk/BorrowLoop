import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReviewDecision } from "@/lib/items/review-reasons";
import type { CommunityAccessResult } from "@/server/auth/guards";

const { getCommunityAccessMock, reviewListingMock, refreshMock } = vi.hoisted(() => ({
  getCommunityAccessMock: vi.fn<
    (input: { params: unknown; level: "member" | "admin"; callbackPath: string }) => Promise<{
      user: { id: string; name: string | null; image: string | null };
      access: CommunityAccessResult;
    }>
  >(),
  reviewListingMock: vi.fn<
    (
      user: { id: string },
      input: { communityId: string; itemId: string; decision: ReviewDecision },
    ) => Promise<"reviewed" | "not_found">
  >(),
  refreshMock: vi.fn(),
}));

vi.mock("server-only", () => ({}));
// The existing US-1 guard: session (requireUser) plus the admin-role check.
vi.mock("@/server/auth/community-access", () => ({ getCommunityAccess: getCommunityAccessMock }));
vi.mock("@/server/dal/listing-review", () => ({ reviewListing: reviewListingMock }));
vi.mock("next/cache", () => ({ refresh: refreshMock }));

import { reviewListingAction, type ReviewListingState } from "./actions";

// US-2 admin decision (AC6–AC8). The real reviewDecisionSchema runs inside the
// action; only I/O (session and role, database, router refresh) is mocked.

const SESSION_USER = { id: "admin-user-id", name: "Ann", image: null };
const COMMUNITY_ID = "clx0community0001";
const ITEM_ID = "clx0item00000001";
const IDLE: ReviewListingState = { status: "idle" };
const GENERIC_ERROR = {
  status: "error",
  message: "We couldn't save that decision. Refresh the page and try again.",
};
const VALIDATION_ERROR = {
  status: "error",
  message: "Choose a reason, and add a note of up to 500 characters (required for Other).",
};

function form(fields: Record<string, string | Blob>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.append(name, value);
  return data;
}

function approveForm(extra: Record<string, string | Blob> = {}): FormData {
  return form({ communityId: COMMUNITY_ID, itemId: ITEM_ID, decision: "approve", ...extra });
}

function rejectForm(extra: Record<string, string | Blob> = {}): FormData {
  return form({ communityId: COMMUNITY_ID, itemId: ITEM_ID, decision: "reject", ...extra });
}

function expectNothingSaved() {
  expect(reviewListingMock).not.toHaveBeenCalled();
  expect(refreshMock).not.toHaveBeenCalled();
}

beforeEach(() => {
  getCommunityAccessMock.mockReset();
  reviewListingMock.mockReset();
  refreshMock.mockReset();

  getCommunityAccessMock.mockResolvedValue({
    user: SESSION_USER,
    access: { decision: "allow", communityId: COMMUNITY_ID },
  });
  reviewListingMock.mockResolvedValue("reviewed");
});

describe("reviewListingAction access", () => {
  it("lets the sign-in redirect propagate and saves nothing", async () => {
    getCommunityAccessMock.mockRejectedValue(new Error("NEXT_REDIRECT:/sign-in"));

    await expect(reviewListingAction(IDLE, approveForm())).rejects.toThrow("NEXT_REDIRECT");
    expect(getCommunityAccessMock).toHaveBeenCalledTimes(1);
    expectNothingSaved();
  });

  it("checks the admin role through the US-1 guard with only the submitted communityId", async () => {
    await reviewListingAction(IDLE, approveForm({ role: "ADMIN", userId: "attacker-id" }));

    expect(getCommunityAccessMock).toHaveBeenCalledWith(
      expect.objectContaining({ params: { communityId: COMMUNITY_ID }, level: "admin" }),
    );
  });

  it.each<[string, CommunityAccessResult]>([
    ["a member who isn't an admin", { decision: "forbidden" }],
    ["an admin of another community (not a member here)", { decision: "not_found" }],
  ])("returns the generic error for %s and saves nothing", async (_label, access) => {
    getCommunityAccessMock.mockResolvedValue({ user: SESSION_USER, access });

    await expect(reviewListingAction(IDLE, approveForm())).resolves.toStrictEqual(GENERIC_ERROR);
    expectNothingSaved();
  });
});

describe("reviewListingAction data passed to reviewListing", () => {
  it("approves with the session user, the guard's communityId, and the itemId", async () => {
    await reviewListingAction(IDLE, approveForm());

    expect(reviewListingMock).toHaveBeenCalledTimes(1);
    expect(reviewListingMock).toHaveBeenCalledWith(
      { id: SESSION_USER.id },
      { communityId: COMMUNITY_ID, itemId: ITEM_ID, decision: { decision: "approve" } },
    );
  });

  it("ignores reason and note sent with an approval", async () => {
    await reviewListingAction(IDLE, approveForm({ reason: "WEAPON", note: "Leftover text." }));

    expect(reviewListingMock.mock.calls[0]?.[1]?.decision).toStrictEqual({ decision: "approve" });
  });

  it("rejects with PHOTO_UNCLEAR and an empty note as note null", async () => {
    await reviewListingAction(IDLE, rejectForm({ reason: "PHOTO_UNCLEAR", note: "" }));

    expect(reviewListingMock).toHaveBeenCalledWith(
      { id: SESSION_USER.id },
      {
        communityId: COMMUNITY_ID,
        itemId: ITEM_ID,
        decision: { decision: "reject", reason: "PHOTO_UNCLEAR", note: null },
      },
    );
  });

  it("rejects with PHOTO_UNCLEAR and no note field as note null", async () => {
    await reviewListingAction(IDLE, rejectForm({ reason: "PHOTO_UNCLEAR" }));

    expect(reviewListingMock.mock.calls[0]?.[1]?.decision).toStrictEqual({
      decision: "reject",
      reason: "PHOTO_UNCLEAR",
      note: null,
    });
  });

  it("rejects with OTHER and a trimmed note", async () => {
    await reviewListingAction(IDLE, rejectForm({ reason: "OTHER", note: "  Listed twice.  " }));

    expect(reviewListingMock.mock.calls[0]?.[1]?.decision).toStrictEqual({
      decision: "reject",
      reason: "OTHER",
      note: "Listed twice.",
    });
  });

  it("ignores extra form fields named reviewedById, status, ownerId and userId", async () => {
    await reviewListingAction(
      IDLE,
      approveForm({ reviewedById: "attacker-id", status: "PUBLISHED", ownerId: "attacker-id", userId: "attacker-id" }),
    );

    expect(reviewListingMock).toHaveBeenCalledTimes(1);
    const [user, input] = reviewListingMock.mock.calls[0] ?? [];
    expect(user).toStrictEqual({ id: SESSION_USER.id });
    expect(input).toStrictEqual({ communityId: COMMUNITY_ID, itemId: ITEM_ID, decision: { decision: "approve" } });
  });
});

describe("reviewListingAction validation", () => {
  it.each<[string, () => FormData]>([
    ["OTHER without a note", () => rejectForm({ reason: "OTHER" })],
    ["OTHER with an empty note", () => rejectForm({ reason: "OTHER", note: "" })],
    // Review Focus 1, end to end: a note of only spaces is "note required".
    ["OTHER with a note of only spaces", () => rejectForm({ reason: "OTHER", note: "   " })],
    ["a note over 500 characters", () => rejectForm({ reason: "PHOTO_UNCLEAR", note: "a".repeat(501) })],
    ["a rejection without a reason", () => rejectForm()],
    ["an unknown reason", () => rejectForm({ reason: "SPAM" })],
    ["an unknown decision", () => approveForm({ decision: "publish" })],
    ["a missing decision", () => form({ communityId: COMMUNITY_ID, itemId: ITEM_ID })],
    ["a file instead of a note", () => rejectForm({ reason: "OTHER", note: new Blob(["x"]) })],
  ])("returns the validation message for %s and saves nothing", async (_label, makeForm) => {
    await expect(reviewListingAction(IDLE, makeForm())).resolves.toStrictEqual(VALIDATION_ERROR);
    expectNothingSaved();
  });

  it.each<[string, () => FormData]>([
    ["a malformed itemId", () => approveForm({ itemId: "bad id" })],
    ["an itemId over 64 characters", () => approveForm({ itemId: "a".repeat(65) })],
    ["a missing itemId", () => form({ communityId: COMMUNITY_ID, decision: "approve" })],
    ["a file instead of an itemId", () => approveForm({ itemId: new Blob(["x"]) })],
  ])("returns the generic error for %s and saves nothing", async (_label, makeForm) => {
    await expect(reviewListingAction(IDLE, makeForm())).resolves.toStrictEqual(GENERIC_ERROR);
    expectNothingSaved();
  });
});

describe("reviewListingAction results", () => {
  it.each<["approve" | "reject", () => FormData]>([
    ["approve", () => approveForm()],
    ["reject", () => rejectForm({ reason: "WEAPON" })],
  ])("returns done for %s and refreshes the page once", async (decision, makeForm) => {
    await expect(reviewListingAction(IDLE, makeForm())).resolves.toStrictEqual({ status: "done", decision });
    expect(refreshMock).toHaveBeenCalledTimes(1);
  });

  it("returns the generic error for 'not_found' (already decided, or no longer an admin) and doesn't refresh", async () => {
    reviewListingMock.mockResolvedValue("not_found");

    await expect(reviewListingAction(IDLE, approveForm())).resolves.toStrictEqual(GENERIC_ERROR);
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("hides database errors behind the generic message and doesn't refresh", async () => {
    reviewListingMock.mockRejectedValue(new Error('connect ECONNREFUSED 10.0.0.5:5432 password="secret"'));

    const state = await reviewListingAction(IDLE, approveForm());

    expect(state).toStrictEqual(GENERIC_ERROR);
    expect(JSON.stringify(state)).not.toMatch(/ECONNREFUSED|secret|5432/);
    expect(refreshMock).not.toHaveBeenCalled();
  });
});
