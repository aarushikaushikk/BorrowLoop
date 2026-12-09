import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireUserMock, markReadMock, refreshMock } = vi.hoisted(() => ({
  requireUserMock: vi.fn<
    (callbackPath?: unknown) => Promise<{ id: string; name: string | null; image: string | null }>
  >(),
  markReadMock: vi.fn<(user: { id: string }, upTo: Date) => Promise<number>>(),
  refreshMock: vi.fn(),
}));

vi.mock("@/server/auth/session", () => ({ requireUser: requireUserMock }));
vi.mock("@/server/dal/notifications", () => ({ markNotificationsRead: markReadMock }));
vi.mock("next/cache", () => ({ refresh: refreshMock }));

import { markNotificationsReadAction } from "@/app/(app)/notifications/actions";

// #57: the Server Action the notifications page calls once it's open. Server
// Actions are public POST endpoints, so it checks the session and validates
// its one argument itself.

const SESSION_USER = { id: "session-user-id", name: "Lee", image: null };
const UP_TO = "2026-12-08T11:00:00.000Z";
const GENERIC_ERROR = { status: "error", message: "We couldn't update your notifications." };

beforeEach(() => {
  requireUserMock.mockReset();
  markReadMock.mockReset();
  refreshMock.mockReset();
  requireUserMock.mockResolvedValue(SESSION_USER);
  markReadMock.mockResolvedValue(1);
});

describe("markNotificationsReadAction", () => {
  it("requires a session first, returning to /notifications after sign-in", async () => {
    requireUserMock.mockRejectedValue(new Error("NEXT_REDIRECT:/sign-in?callbackUrl=%2Fnotifications"));

    await expect(markNotificationsReadAction(UP_TO)).rejects.toThrow("NEXT_REDIRECT");
    expect(requireUserMock).toHaveBeenCalledWith("/notifications");
    expect(markReadMock).not.toHaveBeenCalled();
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("marks the session user's notifications read up to the given time", async () => {
    await expect(markNotificationsReadAction(UP_TO)).resolves.toStrictEqual({ status: "done" });

    expect(markReadMock).toHaveBeenCalledTimes(1);
    expect(markReadMock).toHaveBeenCalledWith({ id: SESSION_USER.id }, new Date(UP_TO));
  });

  // Bug (#57 manual run, 2026-12-08): refreshing straight after marking read
  // re-rendered the open page with everything read, so the "New" labels
  // vanished before the user could see them. The page keeps what it showed;
  // the next page load reads the new state.
  it("doesn't refresh the open page, so its New labels stay until the next visit", async () => {
    await markNotificationsReadAction(UP_TO);

    expect(refreshMock).not.toHaveBeenCalled();
  });

  it.each([
    ["an empty string", ""],
    ["a date without a time", "2026-12-08"],
    ["free text", "yesterday"],
    ["a number", 1765191600000],
    ["an object", { upTo: UP_TO, userId: "attacker-id" }],
    ["undefined", undefined],
  ])("rejects %s without touching the database", async (_label, upTo) => {
    await expect(markNotificationsReadAction(upTo)).resolves.toStrictEqual(GENERIC_ERROR);

    expect(markReadMock).not.toHaveBeenCalled();
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("returns the generic error, never the internal one, when the update fails", async () => {
    markReadMock.mockRejectedValue(new Error("connection refused at 10.0.0.5"));

    const result = await markNotificationsReadAction(UP_TO);

    expect(result).toStrictEqual(GENERIC_ERROR);
    expect(JSON.stringify(result)).not.toContain("10.0.0.5");
    expect(refreshMock).not.toHaveBeenCalled();
  });
});
