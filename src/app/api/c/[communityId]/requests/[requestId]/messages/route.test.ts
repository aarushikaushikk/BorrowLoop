import { beforeEach, describe, expect, it, vi } from "vitest";

const { getCurrentUserMock, listMessagesMock, postMessageMock } = vi.hoisted(() => ({
  getCurrentUserMock: vi.fn(),
  listMessagesMock: vi.fn(),
  postMessageMock: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth/session", () => ({ getCurrentUser: getCurrentUserMock }));
vi.mock("@/server/dal/messages", () => ({ listMessages: listMessagesMock, postMessage: postMessageMock }));

import { GET, POST } from "@/app/api/c/[communityId]/requests/[requestId]/messages/route";

// US-9 (#22) AC1 to AC5 at the HTTP boundary. The DAL is mocked: these tests
// pin who is asked (always the session user), what is validated, and how each
// DAL answer maps to a status code. Every denial looks the same (403).

const SESSION_USER = { id: "session-user", name: "Sam", image: null };
const COMMUNITY_ID = "community-1";
const REQUEST_ID = "request-1";
const BASE_URL = `https://borrowloop.test/api/c/${COMMUNITY_ID}/requests/${REQUEST_ID}/messages`;

function params(overrides: { communityId?: string; requestId?: string } = {}) {
  return { params: Promise.resolve({ communityId: COMMUNITY_ID, requestId: REQUEST_ID, ...overrides }) };
}

function getRequest(query = ""): Request {
  return new Request(`${BASE_URL}${query}`, { method: "GET" });
}

function postRequest(body: unknown): Request {
  return new Request(BASE_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const CREATED_AT = new Date("2030-06-11T09:30:00.000Z");

const okListing = {
  status: "ok" as const,
  messages: [{ id: "m1", mine: false, senderName: "Lena", body: "Hello", createdAt: CREATED_AT }],
  state: "APPROVED" as const,
  writable: true,
  itemTitle: "Drill",
  otherPartyName: "Lena",
};

beforeEach(() => {
  getCurrentUserMock.mockReset();
  listMessagesMock.mockReset();
  postMessageMock.mockReset();
  getCurrentUserMock.mockResolvedValue(SESSION_USER);
  listMessagesMock.mockResolvedValue(okListing);
  postMessageMock.mockResolvedValue({
    status: "ok",
    message: { id: "m2", mine: true, senderName: "Sam", body: "Hi", createdAt: CREATED_AT },
  });
});

describe("GET messages", () => {
  it("AC1: returns the thread, its state and the other party for a participant", async () => {
    const response = await GET(getRequest(), params());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      messages: [{ id: "m1", mine: false, senderName: "Lena", body: "Hello", createdAt: CREATED_AT.toISOString() }],
      state: "APPROVED",
      writable: true,
      itemTitle: "Drill",
      otherPartyName: "Lena",
    });
  });

  it("AC5: reports a closed thread as not writable", async () => {
    listMessagesMock.mockResolvedValue({ ...okListing, state: "RETURNED", writable: false });

    const response = await GET(getRequest(), params());

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ state: "RETURNED", writable: false });
  });

  it("asks the DAL about the session user and the path's community and request", async () => {
    await GET(getRequest(), params());

    expect(listMessagesMock).toHaveBeenCalledTimes(1);
    const [user, input] = listMessagesMock.mock.calls[0] ?? [];
    expect(user).toMatchObject({ id: SESSION_USER.id });
    expect(input).toMatchObject({ communityId: COMMUNITY_ID, requestId: REQUEST_ID });
  });

  it("AC3: passes the polling cursor to the DAL", async () => {
    await GET(getRequest("?after=m1"), params());

    const [, input] = listMessagesMock.mock.calls[0] ?? [];
    expect(input).toMatchObject({ after: "m1" });
  });

  it("never exposes any sender ID", async () => {
    listMessagesMock.mockResolvedValue({
      ...okListing,
      messages: [{ ...okListing.messages[0], senderId: "secret-user-id" }],
    });

    const body = await (await GET(getRequest(), params())).text();

    expect(body).not.toContain("secret-user-id");
  });

  it("sets Cache-Control: no-store", async () => {
    const response = await GET(getRequest(), params());

    expect(response.headers.get("cache-control")).toContain("no-store");
  });

  it("answers 401 without a session and asks the DAL nothing", async () => {
    getCurrentUserMock.mockResolvedValue(null);

    const response = await GET(getRequest(), params());

    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(listMessagesMock).not.toHaveBeenCalled();
  });

  it("AC2: answers 403 with the same body whenever the DAL denies", async () => {
    listMessagesMock.mockResolvedValue({ status: "forbidden" });

    const response = await GET(getRequest(), params());

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Forbidden" });
    expect(response.headers.get("cache-control")).toContain("no-store");
  });

  it.each([
    ["a malformed community ID", { communityId: "bad id!" }],
    ["a malformed request ID", { requestId: "../etc" }],
    ["an over-long request ID", { requestId: "a".repeat(65) }],
  ])("AC2: answers %s with the same 403 and asks the DAL nothing", async (_label, overrides) => {
    const response = await GET(getRequest(), params(overrides));

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Forbidden" });
    expect(listMessagesMock).not.toHaveBeenCalled();
  });

  it.each([["a malformed cursor", "?after=bad%20id"], ["an unknown parameter", "?userId=someone-else"]])(
    "answers 400 for %s and asks the DAL nothing",
    async (_label, query) => {
      const response = await GET(getRequest(query), params());

      expect(response.status).toBe(400);
      expect(listMessagesMock).not.toHaveBeenCalled();
    },
  );

  it("answers an unexpected failure with a generic 500 and no internal details", async () => {
    listMessagesMock.mockRejectedValue(new Error("PrismaClientKnownRequestError: secret detail"));

    const response = await GET(getRequest(), params());
    const body = await response.text();

    expect(response.status).toBe(500);
    expect(body).not.toContain("Prisma");
    expect(body).not.toContain("secret detail");
  });
});

describe("POST messages", () => {
  it("AC1: posts as the session user and answers 201 with the new message", async () => {
    const response = await POST(postRequest({ body: "Hi" }), params());

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({
      message: { id: "m2", mine: true, senderName: "Sam", body: "Hi", createdAt: CREATED_AT.toISOString() },
    });
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(postMessageMock).toHaveBeenCalledTimes(1);
    const [user, input] = postMessageMock.mock.calls[0] ?? [];
    expect(user).toMatchObject({ id: SESSION_USER.id });
    expect(input).toMatchObject({ communityId: COMMUNITY_ID, requestId: REQUEST_ID, body: "Hi" });
  });

  it("AC4: passes the trimmed body to the DAL", async () => {
    await POST(postRequest({ body: "   Hi there \n" }), params());

    const [, input] = postMessageMock.mock.calls[0] ?? [];
    expect(input).toMatchObject({ body: "Hi there" });
  });

  it("AC4: accepts a 1,000-character body", async () => {
    const body = "a".repeat(1000);

    const response = await POST(postRequest({ body }), params());

    expect(response.status).toBe(201);
    const [, input] = postMessageMock.mock.calls[0] ?? [];
    expect(input).toMatchObject({ body });
  });

  it.each([
    ["an empty body", { body: "" }],
    ["a whitespace-only body", { body: "  \n\t " }],
    ["a 1,001-character body", { body: "a".repeat(1001) }],
    ["a missing body", {}],
    ["a non-string body", { body: 42 }],
    ["a client-supplied senderId", { body: "Hi", senderId: "someone-else" }],
    ["a client-supplied status", { body: "Hi", status: "APPROVED" }],
    ["a client-supplied requestId", { body: "Hi", requestId: "other-request" }],
  ])("AC4: rejects %s with 400 and posts nothing", async (_label, payload) => {
    const response = await POST(postRequest(payload), params());

    expect(response.status).toBe(400);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(postMessageMock).not.toHaveBeenCalled();
  });

  it.each([["malformed JSON", "{not json"], ["an empty request body", ""], ["a JSON array", "[]"], ["JSON null", "null"]])(
    "rejects %s with 400 and posts nothing",
    async (_label, raw) => {
      const response = await POST(postRequest(raw), params());

      expect(response.status).toBe(400);
      expect(postMessageMock).not.toHaveBeenCalled();
    },
  );

  it("never posts as a user named in the body", async () => {
    await POST(postRequest({ body: "Hi", senderId: "someone-else" }), params());
    await POST(postRequest({ body: "Hi" }), params());

    for (const [user] of postMessageMock.mock.calls) {
      expect(user).toMatchObject({ id: SESSION_USER.id });
    }
  });

  it("answers 401 without a session and posts nothing", async () => {
    getCurrentUserMock.mockResolvedValue(null);

    const response = await POST(postRequest({ body: "Hi" }), params());

    expect(response.status).toBe(401);
    expect(postMessageMock).not.toHaveBeenCalled();
  });

  it("AC2: answers 403 with the same body whenever the DAL denies", async () => {
    postMessageMock.mockResolvedValue({ status: "forbidden" });

    const response = await POST(postRequest({ body: "Hi" }), params());

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Forbidden" });
  });

  it("AC2: gives the 403 for malformed path IDs and posts nothing", async () => {
    const response = await POST(postRequest({ body: "Hi" }), params({ requestId: "bad id!" }));

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Forbidden" });
    expect(postMessageMock).not.toHaveBeenCalled();
  });

  it("AC5: answers 409 with a user-safe error when the thread is read-only", async () => {
    postMessageMock.mockResolvedValue({ status: "read_only" });

    const response = await POST(postRequest({ body: "Hi" }), params());
    const body: unknown = await response.json();

    expect(response.status).toBe(409);
    expect(body).toEqual({ error: expect.any(String) });
  });

  it("answers an unexpected failure with a generic 500 and no internal details", async () => {
    postMessageMock.mockRejectedValue(new Error("PrismaClientKnownRequestError: secret detail"));

    const response = await POST(postRequest({ body: "Hi" }), params());
    const body = await response.text();

    expect(response.status).toBe(500);
    expect(body).not.toContain("Prisma");
    expect(body).not.toContain("secret detail");
  });
});

describe("POST messages content type (security review F3)", () => {
  it("rejects a body that isn't application/json with 400 and posts nothing", async () => {
    getCurrentUserMock.mockResolvedValue({ id: "user-1", name: "Bob", image: null });
    const request = new Request(BASE_URL, {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: JSON.stringify({ body: "cross-site form" }),
    });

    const response = await POST(request, params());

    expect(response.status).toBe(400);
    expect(postMessageMock).not.toHaveBeenCalled();
  });
});
