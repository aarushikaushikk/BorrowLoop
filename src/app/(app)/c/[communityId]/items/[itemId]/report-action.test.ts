import { beforeEach, describe, expect, it, vi } from "vitest";
import { form } from "@/test/form-data";
import type { ReportInput } from "@/lib/moderation/moderation";
import type { CommunityAccessResult } from "@/server/auth/guards";

const { getCommunityAccessMock, createReportMock, refreshMock } = vi.hoisted(() => ({
  getCommunityAccessMock: vi.fn<
    (input: { params: unknown; level: "member" | "admin"; callbackPath: string }) => Promise<{
      user: { id: string; name: string | null; image: string | null };
      access: CommunityAccessResult;
    }>
  >(),
  createReportMock: vi.fn<
    (
      user: { id: string },
      input: { communityId: string; itemId: string; report: ReportInput },
    ) => Promise<"created" | "already_reported" | "not_found">
  >(),
  refreshMock: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth/community-access", () => ({ getCommunityAccess: getCommunityAccessMock }));
vi.mock("@/server/dal/reports", () => ({ createReport: createReportMock }));
vi.mock("@/server/dal/availability", () => ({ addBlockedRange: vi.fn(), removeBlockedRange: vi.fn() }));
vi.mock("next/cache", () => ({ refresh: refreshMock }));

import { reportListingAction, type ReportListingState } from "./actions";

// US-8 AC1 (and the member-level access part of AC6): a member reports a live
// listing. The real reportInputSchema runs inside the action; only I/O
// (session and membership, database) is mocked.

const SESSION_USER = { id: "member-user-id", name: "Lee", image: null };
const COMMUNITY_ID = "clx0community0001";
const ITEM_ID = "clx0item00000001";
const IDLE: ReportListingState = { status: "idle" };

function reportForm(extra: Record<string, string | Blob> = {}): FormData {
  return form({ communityId: COMMUNITY_ID, itemId: ITEM_ID, reason: "WEAPON", note: "Looks like a replica.", ...extra });
}

/** The error state the action returned, with its message. */
async function errorOf(data: FormData): Promise<string> {
  const state = await reportListingAction(IDLE, data);
  expect(state.status).toBe("error");
  const message = state.status === "error" ? state.message : "";
  expect(message.length).toBeGreaterThan(0);
  return message;
}

beforeEach(() => {
  getCommunityAccessMock.mockReset();
  createReportMock.mockReset();
  refreshMock.mockReset();

  getCommunityAccessMock.mockResolvedValue({
    user: SESSION_USER,
    access: { decision: "allow", communityId: COMMUNITY_ID },
  });
  createReportMock.mockResolvedValue("created");
});

describe("AC1/AC6: reportListingAction access", () => {
  it("lets the sign-in redirect propagate and creates nothing", async () => {
    getCommunityAccessMock.mockRejectedValue(new Error("NEXT_REDIRECT:/sign-in"));

    await expect(reportListingAction(IDLE, reportForm())).rejects.toThrow("NEXT_REDIRECT");
    expect(createReportMock).not.toHaveBeenCalled();
  });

  it("checks member-level access through the US-1 guard with only the submitted communityId", async () => {
    await reportListingAction(IDLE, reportForm({ role: "ADMIN", userId: "attacker-id" }));

    expect(getCommunityAccessMock).toHaveBeenCalledTimes(1);
    expect(getCommunityAccessMock).toHaveBeenCalledWith(
      expect.objectContaining({ params: { communityId: COMMUNITY_ID }, level: "member" }),
    );
  });

  it.each<[string, CommunityAccessResult]>([
    ["a non-member of the community", { decision: "not_found" }],
    ["a member without access", { decision: "forbidden" }],
  ])("returns an error for %s and creates nothing", async (_label, access) => {
    getCommunityAccessMock.mockResolvedValue({ user: SESSION_USER, access });

    await errorOf(reportForm());
    expect(createReportMock).not.toHaveBeenCalled();
  });
});

describe("AC1: reportListingAction validation", () => {
  it.each<[string, () => FormData]>([
    ["a missing itemId", () => form({ communityId: COMMUNITY_ID, reason: "WEAPON" })],
    ["a malformed itemId", () => reportForm({ itemId: "bad id" })],
    ["an itemId over 64 characters", () => reportForm({ itemId: "a".repeat(65) })],
    ["a file instead of an itemId", () => reportForm({ itemId: new Blob(["x"]) })],
    ["a missing reason", () => form({ communityId: COMMUNITY_ID, itemId: ITEM_ID })],
    ["an unknown reason", () => reportForm({ reason: "SPAM" })],
    ["an admin dismiss reason", () => reportForm({ reason: "NO_VIOLATION" })],
    ["OTHER without a note", () => reportForm({ reason: "OTHER", note: "" })],
    ["OTHER with a note of only spaces", () => reportForm({ reason: "OTHER", note: "   " })],
    ["a note over 500 characters", () => reportForm({ note: "a".repeat(501) })],
    ["a file instead of a note", () => reportForm({ note: new Blob(["x"]) })],
  ])("returns an error for %s and creates nothing", async (_label, makeForm) => {
    await errorOf(makeForm());
    expect(createReportMock).not.toHaveBeenCalled();
  });
});

describe("AC1: reportListingAction data passed to createReport", () => {
  it("passes the session user, the guard's communityId, the itemId, and the validated report", async () => {
    await reportListingAction(IDLE, reportForm());

    expect(createReportMock).toHaveBeenCalledTimes(1);
    expect(createReportMock).toHaveBeenCalledWith(
      { id: SESSION_USER.id },
      { communityId: COMMUNITY_ID, itemId: ITEM_ID, report: { reason: "WEAPON", note: "Looks like a replica." } },
    );
  });

  it("uses the communityId the guard authorized, not the raw form value", async () => {
    getCommunityAccessMock.mockResolvedValue({
      user: SESSION_USER,
      access: { decision: "allow", communityId: "clx0authorized001" },
    });

    await reportListingAction(IDLE, reportForm({ communityId: "clx0formvalue0001" }));

    expect(createReportMock.mock.calls[0]?.[1]?.communityId).toBe("clx0authorized001");
  });

  it("passes a missing, empty or whitespace-only note as null", async () => {
    await reportListingAction(IDLE, reportForm({ note: "" }));
    await reportListingAction(IDLE, reportForm({ note: "  \n " }));
    await reportListingAction(IDLE, form({ communityId: COMMUNITY_ID, itemId: ITEM_ID, reason: "ADULT" }));

    expect(createReportMock.mock.calls.map((call) => call[1]?.report.note)).toStrictEqual([null, null, null]);
  });

  it("passes a trimmed note", async () => {
    await reportListingAction(IDLE, reportForm({ reason: "OTHER", note: "  Stolen goods.  " }));

    expect(createReportMock.mock.calls[0]?.[1]?.report).toStrictEqual({ reason: "OTHER", note: "Stolen goods." });
  });

  it("ignores extra form fields named reporterId, userId, status and ownerId", async () => {
    await reportListingAction(
      IDLE,
      reportForm({ reporterId: "attacker-id", userId: "attacker-id", status: "ACTIONED", ownerId: "attacker-id" }),
    );

    const [user, input] = createReportMock.mock.calls[0] ?? [];
    expect(user).toStrictEqual({ id: SESSION_USER.id });
    expect(input).toStrictEqual({
      communityId: COMMUNITY_ID,
      itemId: ITEM_ID,
      report: { reason: "WEAPON", note: "Looks like a replica." },
    });
  });
});

describe("AC1: reportListingAction results", () => {
  it("returns 'reported' when the report was created", async () => {
    await expect(reportListingAction(IDLE, reportForm())).resolves.toStrictEqual({ status: "reported" });
  });

  it("returns 'reported' for an already-open report, without revealing that it was a duplicate", async () => {
    createReportMock.mockResolvedValue("already_reported");

    await expect(reportListingAction(IDLE, reportForm())).resolves.toStrictEqual({ status: "reported" });
  });

  it("returns a generic error for 'not_found' (other community, own listing, not live)", async () => {
    createReportMock.mockResolvedValue("not_found");

    await errorOf(reportForm());
  });

  it("hides database errors behind a generic message with no internal detail", async () => {
    createReportMock.mockRejectedValue(new Error('connect ECONNREFUSED 10.0.0.5:5432 password="secret"'));

    const message = await errorOf(reportForm());

    expect(message).not.toMatch(/ECONNREFUSED|secret|5432/);
  });

  it("uses the same message for 'not_found' and for an unexpected error", async () => {
    createReportMock.mockResolvedValueOnce("not_found");
    const notFound = await errorOf(reportForm());
    createReportMock.mockRejectedValueOnce(new Error("boom"));
    const thrown = await errorOf(reportForm());

    expect(thrown).toBe(notFound);
  });
});
