import { beforeEach, describe, expect, it, vi } from "vitest";
import { form } from "@/test/form-data";
import type { ModerationDecisionInput } from "@/lib/moderation/moderation";
import type { CommunityAccessResult } from "@/server/auth/guards";

const { getCommunityAccessMock, decideReportMock, refreshMock } = vi.hoisted(() => ({
  getCommunityAccessMock: vi.fn<
    (input: { params: unknown; level: "member" | "admin"; callbackPath: string }) => Promise<{
      user: { id: string; name: string | null; image: string | null };
      access: CommunityAccessResult;
    }>
  >(),
  decideReportMock: vi.fn<
    (
      user: { id: string },
      input: { communityId: string; reportId: string; decision: ModerationDecisionInput },
    ) => Promise<"decided" | "not_found">
  >(),
  refreshMock: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth/community-access", () => ({ getCommunityAccess: getCommunityAccessMock }));
vi.mock("@/server/dal/reports", () => ({ decideReport: decideReportMock }));
vi.mock("@/server/dal/listing-review", () => ({ reviewListing: vi.fn() }));
vi.mock("next/cache", () => ({ refresh: refreshMock }));

import { moderateReportAction, type ModerateReportState } from "./actions";

// US-8 AC3 and AC6: an admin dismisses or removes a reported listing. The real
// moderationDecisionSchema runs inside the action; only I/O (session and role,
// database, router refresh) is mocked.

const SESSION_USER = { id: "admin-user-id", name: "Ann", image: null };
const COMMUNITY_ID = "clx0community0001";
const REPORT_ID = "clx0report00000001";
const IDLE: ModerateReportState = { status: "idle" };

function dismissForm(extra: Record<string, string | Blob> = {}): FormData {
  return form({ communityId: COMMUNITY_ID, reportId: REPORT_ID, decision: "dismiss", reason: "NO_VIOLATION", ...extra });
}

function removeForm(extra: Record<string, string | Blob> = {}): FormData {
  return form({ communityId: COMMUNITY_ID, reportId: REPORT_ID, decision: "remove", reason: "WEAPON", ...extra });
}

function expectNothingSaved() {
  expect(decideReportMock).not.toHaveBeenCalled();
  expect(refreshMock).not.toHaveBeenCalled();
}

/** The error message the action returned. */
async function errorOf(data: FormData): Promise<string> {
  const state = await moderateReportAction(IDLE, data);
  expect(state.status).toBe("error");
  const message = state.status === "error" ? state.message : "";
  expect(message.length).toBeGreaterThan(0);
  return message;
}

beforeEach(() => {
  getCommunityAccessMock.mockReset();
  decideReportMock.mockReset();
  refreshMock.mockReset();

  getCommunityAccessMock.mockResolvedValue({
    user: SESSION_USER,
    access: { decision: "allow", communityId: COMMUNITY_ID },
  });
  decideReportMock.mockResolvedValue("decided");
});

describe("AC6: moderateReportAction access", () => {
  it("lets the sign-in redirect propagate and saves nothing", async () => {
    getCommunityAccessMock.mockRejectedValue(new Error("NEXT_REDIRECT:/sign-in"));

    await expect(moderateReportAction(IDLE, dismissForm())).rejects.toThrow("NEXT_REDIRECT");
    expectNothingSaved();
  });

  it("checks the admin role through the US-1 guard with only the submitted communityId", async () => {
    await moderateReportAction(IDLE, dismissForm({ role: "ADMIN", userId: "attacker-id" }));

    expect(getCommunityAccessMock).toHaveBeenCalledWith(
      expect.objectContaining({ params: { communityId: COMMUNITY_ID }, level: "admin" }),
    );
  });

  it.each<[string, CommunityAccessResult]>([
    ["a member who isn't an admin (forbidden)", { decision: "forbidden" }],
    ["a non-member (not found)", { decision: "not_found" }],
  ])("returns an error for %s and saves nothing", async (_label, access) => {
    getCommunityAccessMock.mockResolvedValue({ user: SESSION_USER, access });

    await errorOf(dismissForm());
    expectNothingSaved();
  });
});

describe("AC3: moderateReportAction validation", () => {
  it.each<[string, () => FormData]>([
    ["a missing reportId", () => form({ communityId: COMMUNITY_ID, decision: "dismiss", reason: "NO_VIOLATION" })],
    ["a malformed reportId", () => dismissForm({ reportId: "bad id" })],
    ["a reportId over 64 characters", () => dismissForm({ reportId: "a".repeat(65) })],
    ["a file instead of a reportId", () => dismissForm({ reportId: new Blob(["x"]) })],
    ["a missing decision", () => form({ communityId: COMMUNITY_ID, reportId: REPORT_ID, reason: "WEAPON" })],
    ["an unknown decision", () => dismissForm({ decision: "approve" })],
    ["a dismissal without a reason", () => form({ communityId: COMMUNITY_ID, reportId: REPORT_ID, decision: "dismiss" })],
    ["a removal without a reason", () => form({ communityId: COMMUNITY_ID, reportId: REPORT_ID, decision: "remove" })],
    ["an unknown reason", () => removeForm({ reason: "SPAM" })],
    ["a removal with a dismiss-only reason (NO_VIOLATION)", () => removeForm({ reason: "NO_VIOLATION" })],
    ["a dismissal with a removal-only reason (WEAPON)", () => dismissForm({ reason: "WEAPON" })],
    ["removing with OTHER and no note", () => removeForm({ reason: "OTHER" })],
    ["dismissing with OTHER and a note of only spaces", () => dismissForm({ reason: "OTHER", note: "   " })],
    ["a note over 500 characters", () => removeForm({ note: "a".repeat(501) })],
    ["a file instead of a note", () => removeForm({ reason: "OTHER", note: new Blob(["x"]) })],
  ])("returns an error for %s and saves nothing", async (_label, makeForm) => {
    await errorOf(makeForm());
    expectNothingSaved();
  });
});

describe("AC3/AC4: moderateReportAction data passed to decideReport", () => {
  it("dismisses with the session user, the guard's communityId, the reportId and the parsed decision", async () => {
    await moderateReportAction(IDLE, dismissForm());

    expect(decideReportMock).toHaveBeenCalledTimes(1);
    expect(decideReportMock).toHaveBeenCalledWith(
      { id: SESSION_USER.id },
      {
        communityId: COMMUNITY_ID,
        reportId: REPORT_ID,
        decision: { decision: "dismiss", reason: "NO_VIOLATION", note: null },
      },
    );
  });

  it("removes with a reason from the review list and a trimmed note", async () => {
    await moderateReportAction(IDLE, removeForm({ reason: "OTHER", note: "  Recalled product.  " }));

    expect(decideReportMock.mock.calls[0]?.[1]).toStrictEqual({
      communityId: COMMUNITY_ID,
      reportId: REPORT_ID,
      decision: { decision: "remove", reason: "OTHER", note: "Recalled product." },
    });
  });

  it("passes an empty or missing note as null", async () => {
    await moderateReportAction(IDLE, removeForm({ note: "" }));
    await moderateReportAction(IDLE, removeForm());

    expect(decideReportMock.mock.calls.map((call) => call[1]?.decision.note)).toStrictEqual([null, null]);
  });

  it("uses the communityId the guard authorized, not the raw form value", async () => {
    getCommunityAccessMock.mockResolvedValue({
      user: SESSION_USER,
      access: { decision: "allow", communityId: "clx0authorized001" },
    });

    await moderateReportAction(IDLE, dismissForm({ communityId: "clx0formvalue0001" }));

    expect(decideReportMock.mock.calls[0]?.[1]?.communityId).toBe("clx0authorized001");
  });

  it("ignores extra form fields named adminId, userId, status, itemId and ownerId", async () => {
    await moderateReportAction(
      IDLE,
      removeForm({ adminId: "attacker-id", userId: "attacker-id", status: "ACTIONED", itemId: "other", ownerId: "attacker-id" }),
    );

    const [user, input] = decideReportMock.mock.calls[0] ?? [];
    expect(user).toStrictEqual({ id: SESSION_USER.id });
    expect(input).toStrictEqual({
      communityId: COMMUNITY_ID,
      reportId: REPORT_ID,
      decision: { decision: "remove", reason: "WEAPON", note: null },
    });
  });
});

describe("AC3: moderateReportAction results", () => {
  it.each<["dismiss" | "remove", () => FormData]>([
    ["dismiss", () => dismissForm()],
    ["remove", () => removeForm()],
  ])("returns done for %s and refreshes the page once", async (decision, makeForm) => {
    await expect(moderateReportAction(IDLE, makeForm())).resolves.toStrictEqual({ status: "done", decision });
    expect(refreshMock).toHaveBeenCalledTimes(1);
  });

  it("returns an error for 'not_found' (already decided, or no longer an admin) and doesn't refresh", async () => {
    decideReportMock.mockResolvedValue("not_found");

    await errorOf(dismissForm());
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("hides database errors behind a generic message and doesn't refresh", async () => {
    decideReportMock.mockRejectedValue(new Error('connect ECONNREFUSED 10.0.0.5:5432 password="secret"'));

    const message = await errorOf(removeForm());

    expect(message).not.toMatch(/ECONNREFUSED|secret|5432/);
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("uses the same message for 'not_found' and for an unexpected error", async () => {
    decideReportMock.mockResolvedValueOnce("not_found");
    const notFound = await errorOf(dismissForm());
    decideReportMock.mockRejectedValueOnce(new Error("boom"));
    const thrown = await errorOf(dismissForm());

    expect(thrown).toBe(notFound);
  });
});
