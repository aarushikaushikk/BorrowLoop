import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listItems } from "@/test/markup";
import type { CommunityAccessResult } from "@/server/auth/guards";
import type { OpenRequestView } from "@/server/dal/open-requests";
import type { SearchItemsInput } from "@/server/dal/search";
import type { SearchCandidate } from "@/server/domain/search/types";

// connection() only works inside a real Next.js request; it is a no-op here.
const { connectionMock } = vi.hoisted(() => ({ connectionMock: vi.fn(async () => {}) }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: connectionMock,
}));

const { getCommunityAccessMock, searchItemsMock, listOpenRequestsMock, notFoundMock } = vi.hoisted(() => ({
  getCommunityAccessMock: vi.fn<
    (input: { params: unknown; level: "member" | "admin"; callbackPath: string }) => Promise<{
      user: { id: string; name: string | null; image: string | null };
      access: CommunityAccessResult;
    }>
  >(),
  searchItemsMock: vi.fn<(user: { id: string }, input: SearchItemsInput) => Promise<SearchCandidate[]>>(),
  listOpenRequestsMock: vi.fn<(user: { id: string }, communityId: string, now: Date) => Promise<OpenRequestView[]>>(),
  notFoundMock: vi.fn((): never => {
    throw new Error("NEXT_HTTP_ERROR_FALLBACK;404");
  }),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth/community-access", () => ({ getCommunityAccess: getCommunityAccessMock }));
vi.mock("@/server/dal/search", () => ({ searchItems: searchItemsMock }));
vi.mock("@/server/dal/open-requests", () => ({ listOpenRequests: listOpenRequestsMock }));
vi.mock("next/navigation", () => ({ notFound: notFoundMock }));
// Client components: rendered as markers so the test can read the props the page passes.
vi.mock("@/app/(app)/c/[communityId]/search/open-request-form", () => ({
  OpenRequestForm: (props: Record<string, string | null>) =>
    createElement("span", {
      "data-open-request-form": "",
      "data-community-id": props.communityId,
      "data-description": props.defaultDescription,
      "data-start": props.startDate ?? "",
      "data-end": props.endDate ?? "",
    }),
}));
vi.mock("@/app/(app)/c/[communityId]/search/close-open-request-button", () => ({
  CloseOpenRequestButton: (props: { openRequestId: string }) =>
    createElement("span", { "data-close-open-request": props.openRequestId }),
}));

import { SearchContent } from "@/app/(app)/c/[communityId]/search/search-content";

// US-4 (#10): the search page. Domain logic (parsing, synonyms, ranking,
// reasons) runs for real; only the session, the database and client
// components are stubbed. 2026-12-14 is a Monday.

const COMMUNITY_ID = "clx0community0001";
/** What the guard returns after validating; the page must use this, not the raw param. */
const AUTHORIZED_COMMUNITY_ID = "clx0authorized001";
const SESSION_USER = { id: "session-user-id", name: "Bob", image: null };
const NOW = new Date("2026-12-14T12:00:00.000Z");

function day(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

function candidate(overrides: Partial<SearchCandidate> = {}): SearchCandidate {
  return {
    id: "clx0item00000001",
    title: "Cordless drill",
    description: "18V with two batteries",
    category: "TOOLS",
    condition: "GOOD",
    createdAt: new Date("2026-12-01T10:00:00Z"),
    ...overrides,
  };
}

function openRequest(overrides: Partial<OpenRequestView> = {}): OpenRequestView {
  return {
    id: "clx0openrequest01",
    description: "A tent for two",
    startDate: null,
    endDate: null,
    requesterName: "Lee",
    mine: false,
    createdAt: NOW,
    ...overrides,
  };
}

function renderFor(
  searchParams: Record<string, string | string[] | undefined> = {},
  params: unknown = { communityId: COMMUNITY_ID },
) {
  return SearchContent({ params: Promise.resolve(params), searchParams: Promise.resolve(searchParams) }).then(
    renderToStaticMarkup,
  );
}

/** The visible text: tags become spaces, and React's escaped quotes read as quotes again. */
function text(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  connectionMock.mockClear();
  getCommunityAccessMock.mockReset();
  searchItemsMock.mockReset();
  listOpenRequestsMock.mockReset();
  notFoundMock.mockClear();
  getCommunityAccessMock.mockResolvedValue({
    user: SESSION_USER,
    access: { decision: "allow", communityId: AUTHORIZED_COMMUNITY_ID },
  });
  searchItemsMock.mockResolvedValue([]);
  listOpenRequestsMock.mockResolvedValue([]);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("SearchContent authorization", () => {
  it("waits for the request, then checks member access, returning to the search page after sign-in", async () => {
    await renderFor();

    expect(connectionMock).toHaveBeenCalledTimes(1);
    expect(getCommunityAccessMock).toHaveBeenCalledWith({
      params: { communityId: COMMUNITY_ID },
      level: "member",
      callbackPath: `/c/${COMMUNITY_ID}/search`,
    });
  });

  it("renders not-found for a non-member, before reading anything", async () => {
    getCommunityAccessMock.mockResolvedValue({ user: SESSION_USER, access: { decision: "not_found" } });

    await expect(renderFor({ q: "drill" })).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
    expect(searchItemsMock).not.toHaveBeenCalled();
    expect(listOpenRequestsMock).not.toHaveBeenCalled();
  });

  it("lets the sign-in redirect propagate", async () => {
    const redirect = new Error("NEXT_REDIRECT:/sign-in");
    getCommunityAccessMock.mockRejectedValue(redirect);

    await expect(renderFor({ q: "drill" })).rejects.toBe(redirect);
    expect(searchItemsMock).not.toHaveBeenCalled();
  });
});

describe("SearchContent: the search form", () => {
  it("is a GET form with the search text and optional dates, filled in from the URL", async () => {
    const html = await renderFor({ q: "drill" });

    expect(html).toMatch(/<form[^>]*method="get"/i);
    expect(html).toMatch(/<input[^>]*name="q"[^>]*value="drill"/);
    expect(html).toMatch(/<input[^>]*type="date"[^>]*name="startDate"|<input[^>]*name="startDate"[^>]*type="date"/);
    expect(html).toMatch(/<input[^>]*type="date"[^>]*name="endDate"|<input[^>]*name="endDate"[^>]*type="date"/);
  });

  it("doesn't search before anything is submitted", async () => {
    await renderFor();

    expect(searchItemsMock).not.toHaveBeenCalled();
  });

  it("shows the validation message and doesn't search for text that's too short", async () => {
    const html = await renderFor({ q: "x" });

    expect(text(html)).toContain("Describe what you need in at least 2 characters.");
    expect(searchItemsMock).not.toHaveBeenCalled();
  });

  it("says so and doesn't search when the text names a past date", async () => {
    const html = await renderFor({ q: "drill 2026-12-01" });

    expect(text(html)).toContain("That date has already passed.");
    expect(searchItemsMock).not.toHaveBeenCalled();
  });
});

describe("SearchContent: results (AC1, AC2)", () => {
  it("searches for the issue's example with synonyms and Saturday's date, in the authorized community", async () => {
    await renderFor({ q: "something to hang shelves this Saturday" });

    expect(searchItemsMock).toHaveBeenCalledTimes(1);
    const [user, input] = searchItemsMock.mock.calls[0] ?? [];
    expect(user).toStrictEqual({ id: SESSION_USER.id });
    expect(input?.communityId).toBe(AUTHORIZED_COMMUNITY_ID);
    expect(input?.words).toEqual(expect.arrayContaining(["hang", "shelves", "drill", "stud finder"]));
    expect(input?.categories).toContain("TOOLS");
    expect(input?.range).toStrictEqual({ startDate: day("2026-12-19"), endDate: day("2026-12-19") });
  });

  it("uses the form's dates over the ones in the text", async () => {
    await renderFor({ q: "drill this Saturday", startDate: "2026-12-21", endDate: "2026-12-22" });

    expect(searchItemsMock.mock.calls[0]?.[1]?.range).toStrictEqual({
      startDate: day("2026-12-21"),
      endDate: day("2026-12-22"),
    });
  });

  it("shows each match with a link to its item page, its labels, and one reason line", async () => {
    searchItemsMock.mockResolvedValue([
      candidate(),
      candidate({ id: "clx0item00000002", title: "Stud finder", category: "TOOLS", condition: "LIKE_NEW" }),
    ]);

    const html = await renderFor({ q: "something to hang shelves this Saturday" });
    const results = listItems(html);

    expect(results).toHaveLength(2);
    expect(results[0]).toContain(`href="/c/${AUTHORIZED_COMMUNITY_ID}/items/clx0item00000001"`);
    expect(text(results[0] ?? "")).toContain("Cordless drill");
    expect(text(results[0] ?? "")).toContain("Tools");
    expect(text(results[0] ?? "")).toContain("Good");
    expect(text(results[0] ?? "")).toContain('Title matches "drill" (for "hang shelves") · Free Dec 19, 2026');
    expect(text(results[1] ?? "")).toContain('Title matches "stud finder" (for "hang shelves") · Free Dec 19, 2026');
  });

  it("renders titles and reasons as plain text", async () => {
    searchItemsMock.mockResolvedValue([candidate({ title: "<img src=x onerror=alert(1)> drill" })]);

    const html = await renderFor({ q: "drill" });

    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img");
  });

  it("doesn't offer an open request when something matched", async () => {
    searchItemsMock.mockResolvedValue([candidate()]);

    const html = await renderFor({ q: "drill" });

    expect(html).not.toContain("data-open-request-form");
  });
});

describe("SearchContent: no match → open request (AC3)", () => {
  it("offers an open request filled in from the search text and dates", async () => {
    const html = await renderFor({ q: "a tent this weekend" });

    expect(text(html)).toContain("Nothing matched");
    expect(html).toContain(`data-community-id="${AUTHORIZED_COMMUNITY_ID}"`);
    expect(html).toContain('data-description="a tent this weekend"');
    expect(html).toContain('data-start="2026-12-19"');
    expect(html).toContain('data-end="2026-12-20"');
  });

  it("leaves the dates empty when none were searched", async () => {
    const html = await renderFor({ q: "a tent" });

    expect(html).toContain('data-start=""');
    expect(html).toContain('data-end=""');
  });
});

describe("SearchContent: wanted in this community", () => {
  it("reads open requests for the session user and the authorized community, at the current time", async () => {
    await renderFor();

    expect(listOpenRequestsMock).toHaveBeenCalledWith({ id: SESSION_USER.id }, AUTHORIZED_COMMUNITY_ID, NOW);
  });

  it("lists each open request with who posted it and its dates, as plain text", async () => {
    listOpenRequestsMock.mockResolvedValue([
      openRequest({ startDate: day("2026-12-19"), endDate: day("2026-12-20") }),
      openRequest({ id: "clx0openrequest02", description: "<b>ladder</b>", requesterName: null }),
    ]);

    const html = await renderFor();

    expect(text(html)).toContain("Wanted in this community");
    expect(text(html)).toContain("Lee is looking for: A tent for two");
    expect(text(html)).toContain("Dec 19 – Dec 20, 2026");
    expect(text(html)).toContain("A member is looking for:");
    expect(html).toContain("&lt;b&gt;ladder&lt;/b&gt;");
  });

  it("shows a Close button only on the session user's own requests", async () => {
    listOpenRequestsMock.mockResolvedValue([
      openRequest({ id: "clx0openrequest01", mine: true }),
      openRequest({ id: "clx0openrequest02", mine: false }),
    ]);

    const html = await renderFor();

    expect(html).toContain('data-close-open-request="clx0openrequest01"');
    expect(html).not.toContain('data-close-open-request="clx0openrequest02"');
  });

  it("says when nobody is looking for anything", async () => {
    const html = await renderFor();

    expect(text(html)).toContain("No open requests right now.");
  });
});
