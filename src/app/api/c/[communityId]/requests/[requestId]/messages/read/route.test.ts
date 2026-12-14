import { beforeEach, describe, expect, it, vi } from "vitest";

const { getCurrentUserMock, markReadMock } = vi.hoisted(() => ({
  getCurrentUserMock: vi.fn(),
  markReadMock: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth/session", () => ({ getCurrentUser: getCurrentUserMock }));
vi.mock("@/server/dal/messages", () => ({ markConversationRead: markReadMock }));

import { POST } from "@/app/api/c/[communityId]/requests/[requestId]/messages/read/route";

// US-9 (#22) AC6: opening a thread marks the caller's own messages read.
// The marker is always the session user's, never one named by the client.

const SESSION_USER = { id: "session-user", name: "Sam", image: null };
const COMMUNITY_ID = "community-1";
const REQUEST_ID = "request-1";
const URL_ = `https://borrowloop.test/api/c/${COMMUNITY_ID}/requests/${REQUEST_ID}/messages/read`;

function params(overrides: { communityId?: string; requestId?: string } = {}) {
  return { params: Promise.resolve({ communityId: COMMUNITY_ID, requestId: REQUEST_ID, ...overrides }) };
}

function postRequest(body: unknown): Request {
  return new Request(URL_, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

beforeEach(() => {
  getCurrentUserMock.mockReset();
  markReadMock.mockReset();
  getCurrentUserMock.mockResolvedValue(SESSION_USER);
  markReadMock.mockResolvedValue("ok");
});

describe("POST messages/read", () => {
  it("marks the thread read for the session user and answers 200 { ok: true }", async () => {
    const response = await POST(postRequest({ messageId: "m5" }), params());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(markReadMock).toHaveBeenCalledTimes(1);
    const [user, input] = markReadMock.mock.calls[0] ?? [];
    expect(user).toMatchObject({ id: SESSION_USER.id });
    expect(input).toMatchObject({ communityId: COMMUNITY_ID, requestId: REQUEST_ID, messageId: "m5" });
  });

  it("never marks read for a user named in the body", async () => {
    const response = await POST(postRequest({ messageId: "m5", userId: "someone-else" }), params());

    expect(response.status).toBe(400);
    expect(markReadMock).not.toHaveBeenCalled();
  });

  it.each([
    ["a missing messageId", {}],
    ["an empty messageId", { messageId: "" }],
    ["a malformed messageId", { messageId: "bad id!" }],
    ["a non-string messageId", { messageId: 5 }],
    ["an unknown field", { messageId: "m5", lastReadAt: "2099-01-01T00:00:00Z" }],
  ])("rejects %s with 400", async (_label, payload) => {
    const response = await POST(postRequest(payload), params());

    expect(response.status).toBe(400);
    expect(markReadMock).not.toHaveBeenCalled();
  });

  it.each([["malformed JSON", "{nope"], ["an empty request body", ""]])("rejects %s with 400", async (_label, raw) => {
    const response = await POST(postRequest(raw), params());

    expect(response.status).toBe(400);
    expect(markReadMock).not.toHaveBeenCalled();
  });

  it("answers 401 without a session", async () => {
    getCurrentUserMock.mockResolvedValue(null);

    const response = await POST(postRequest({ messageId: "m5" }), params());

    expect(response.status).toBe(401);
    expect(markReadMock).not.toHaveBeenCalled();
  });

  it("AC2: answers 403 with the same body whenever the DAL denies", async () => {
    markReadMock.mockResolvedValue("forbidden");

    const response = await POST(postRequest({ messageId: "m5" }), params());

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Forbidden" });
  });

  it("AC2: gives the same 403 for malformed path IDs and marks nothing", async () => {
    const response = await POST(postRequest({ messageId: "m5" }), params({ communityId: "bad id!" }));

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Forbidden" });
    expect(markReadMock).not.toHaveBeenCalled();
  });

  it("answers an unexpected failure with a generic 500 and no internal details", async () => {
    markReadMock.mockRejectedValue(new Error("PrismaClientKnownRequestError: secret detail"));

    const response = await POST(postRequest({ messageId: "m5" }), params());
    const body = await response.text();

    expect(response.status).toBe(500);
    expect(body).not.toContain("Prisma");
    expect(body).not.toContain("secret detail");
  });
});
