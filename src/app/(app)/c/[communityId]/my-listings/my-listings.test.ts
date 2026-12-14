import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listItems } from "@/test/markup";
import { MyListingsContent } from "@/app/(app)/c/[communityId]/my-listings/my-listings-content";
import type { CommunityAccessResult } from "@/server/auth/guards";
import type { MyListing } from "@/server/dal/my-listings";

// connection() only works inside a real Next.js request; it is a no-op here.
const { connectionMock } = vi.hoisted(() => ({ connectionMock: vi.fn(async () => {}) }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: connectionMock,
}));

const { getCommunityAccessMock, listMyListingsMock, notFoundMock } = vi.hoisted(() => ({
  getCommunityAccessMock: vi.fn<
    (input: { params: unknown; level: "member" | "admin"; callbackPath: string }) => Promise<{
      user: { id: string; name: string | null; image: string | null };
      access: CommunityAccessResult;
    }>
  >(),
  listMyListingsMock: vi.fn<(user: { id: string }, communityId: string) => Promise<MyListing[]>>(),
  notFoundMock: vi.fn((): never => {
    throw new Error("NEXT_HTTP_ERROR_FALLBACK;404");
  }),
}));

vi.mock("@/server/auth/community-access", () => ({ getCommunityAccess: getCommunityAccessMock }));
vi.mock("@/server/dal/my-listings", () => ({ listMyListings: listMyListingsMock }));
vi.mock("next/navigation", () => ({ notFound: notFoundMock }));

// US-2 "My listings" (AC9). Times are relative to a fixed "now".
const COMMUNITY_ID = "clx0community0001";
const SESSION_USER = { id: "session-user-id", name: "Lee", image: null };
const NOW = new Date("2026-12-06T10:00:00Z");
const HOUR_MS = 60 * 60 * 1000;

function hoursAgo(hours: number): Date {
  return new Date(NOW.getTime() - hours * HOUR_MS);
}

function mine(overrides: Partial<MyListing> = {}): MyListing {
  return {
    id: "clx0item00000001",
    title: "Cordless drill",
    state: "awaiting_review",
    submittedAt: hoursAgo(5),
    reviewReason: null,
    reviewNote: null,
    removalReason: null,
    removalNote: null,
    ...overrides,
  };
}

function renderFor(params: unknown) {
  return MyListingsContent({ params: Promise.resolve(params) }).then(renderToStaticMarkup);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  connectionMock.mockClear();
  getCommunityAccessMock.mockReset();
  listMyListingsMock.mockReset();
  notFoundMock.mockClear();
  getCommunityAccessMock.mockResolvedValue({
    user: SESSION_USER,
    access: { decision: "allow", communityId: COMMUNITY_ID },
  });
  listMyListingsMock.mockResolvedValue([]);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("MyListingsContent access", () => {
  it("waits for the request (connection) before checking access", async () => {
    const order: string[] = [];
    connectionMock.mockImplementationOnce(async () => {
      order.push("connection");
    });
    getCommunityAccessMock.mockImplementationOnce(async () => {
      order.push("getCommunityAccess");
      return { user: SESSION_USER, access: { decision: "allow", communityId: COMMUNITY_ID } };
    });

    await renderFor({ communityId: COMMUNITY_ID });

    expect(order).toEqual(["connection", "getCommunityAccess"]);
  });

  it("checks member-level access, returning to My listings after sign-in", async () => {
    await renderFor({ communityId: COMMUNITY_ID });

    expect(getCommunityAccessMock).toHaveBeenCalledWith({
      params: { communityId: COMMUNITY_ID },
      level: "member",
      callbackPath: `/c/${COMMUNITY_ID}/my-listings`,
    });
  });

  it("uses /communities as the return path for an invalid community ID", async () => {
    getCommunityAccessMock.mockResolvedValue({ user: SESSION_USER, access: { decision: "not_found" } });

    await expect(renderFor({ communityId: "bad id" })).rejects.toThrow("404");
    expect(getCommunityAccessMock).toHaveBeenCalledWith(expect.objectContaining({ callbackPath: "/communities" }));
  });

  it("lets the sign-in redirect propagate before reading anything", async () => {
    getCommunityAccessMock.mockRejectedValue(new Error("NEXT_REDIRECT"));

    await expect(renderFor({ communityId: COMMUNITY_ID })).rejects.toThrow("NEXT_REDIRECT");
    expect(listMyListingsMock).not.toHaveBeenCalled();
  });

  it("renders not-found for a non-member without reading listings", async () => {
    getCommunityAccessMock.mockResolvedValue({ user: SESSION_USER, access: { decision: "not_found" } });

    await expect(renderFor({ communityId: COMMUNITY_ID })).rejects.toThrow("404");
    expect(listMyListingsMock).not.toHaveBeenCalled();
  });

  it("reads listings for the session user and the guard's validated community ID", async () => {
    await renderFor({ communityId: COMMUNITY_ID, userId: "attacker-chosen-id" });

    expect(listMyListingsMock).toHaveBeenCalledTimes(1);
    expect(listMyListingsMock).toHaveBeenCalledWith({ id: SESSION_USER.id }, COMMUNITY_ID);
  });
});

describe("MyListingsContent listings", () => {
  it("shows the heading and the empty state, and leaves the back link to the page's nav", async () => {
    const html = await renderFor({ communityId: COMMUNITY_ID });

    expect(html).toMatch(/<h1[^>]*>My listings<\/h1>/);
    expect(html).toContain("You haven&#x27;t listed anything in this community yet.");
    expect(html).not.toContain(`href="/c/${COMMUNITY_ID}"`);
    expect(listItems(html)).toHaveLength(0);
  });

  it("shows an awaiting-review listing with how long ago it was submitted, and no overdue warning", async () => {
    listMyListingsMock.mockResolvedValue([mine({ submittedAt: hoursAgo(30) })]);

    const [item = ""] = listItems(await renderFor({ communityId: COMMUNITY_ID }));

    expect(item).toContain("Cordless drill");
    expect(item).toContain("Awaiting review");
    expect(item).toContain("Submitted 30 hours ago");
    expect(item).not.toMatch(/over 24h|overdue/i);
  });

  it.each([
    ["less than an hour", 0.5, "Submitted less than an hour ago"],
    ["exactly one hour", 1, "Submitted 1 hour ago"],
  ])("words a submission %s ago as text", async (_label, hours, text) => {
    listMyListingsMock.mockResolvedValue([mine({ submittedAt: hoursAgo(hours) })]);

    expect(await renderFor({ communityId: COMMUNITY_ID })).toContain(text);
  });

  it("leaves out the submitted line when an awaiting listing has no submittedAt", async () => {
    listMyListingsMock.mockResolvedValue([mine({ submittedAt: null })]);

    const [item = ""] = listItems(await renderFor({ communityId: COMMUNITY_ID }));

    expect(item).toContain("Awaiting review");
    expect(item).not.toContain("Submitted");
  });

  it("shows a live listing with its title linked to the item page", async () => {
    listMyListingsMock.mockResolvedValue([mine({ id: "clx0item0000live", title: "Live drill", state: "live" })]);

    const [item = ""] = listItems(await renderFor({ communityId: COMMUNITY_ID }));

    expect(item).toContain("Live");
    expect(item).toMatch(new RegExp(`<a[^>]*href="/c/${COMMUNITY_ID}/items/clx0item0000live"[^>]*>Live drill</a>`));
  });

  it("shows a not-approved listing with the reason label and the admin's note", async () => {
    listMyListingsMock.mockResolvedValue([
      mine({ state: "not_approved", reviewReason: "PHOTO_UNCLEAR", reviewNote: "Please retake it in daylight." }),
    ]);

    const [item = ""] = listItems(await renderFor({ communityId: COMMUNITY_ID }));

    expect(item).toContain("Not approved");
    expect(item).toContain("Reason: Photo unclear");
    expect(item).toContain("Please retake it in daylight.");
  });

  it("leaves out the reason and note lines when a not-approved listing has neither", async () => {
    listMyListingsMock.mockResolvedValue([mine({ state: "not_approved", reviewReason: null, reviewNote: null })]);

    const [item = ""] = listItems(await renderFor({ communityId: COMMUNITY_ID }));

    expect(item).toContain("Not approved");
    expect(item).not.toContain("Reason:");
  });

  it("shows a removed listing as removed by an admin, with the moderation reason and note, not as 'Not approved' (US-8)", async () => {
    listMyListingsMock.mockResolvedValue([
      mine({ state: "removed", removalReason: "WEAPON", removalNote: "Confirmed replica." }),
    ]);

    const [item = ""] = listItems(await renderFor({ communityId: COMMUNITY_ID }));

    expect(item).toContain("Removed by an admin");
    expect(item).not.toContain("Not approved");
    expect(item).toContain("Reason: Weapon");
    expect(item).toContain("Confirmed replica.");
  });

  // #58: the owner can now open held and rejected listings on the item page.
  it("links every listing, whatever its state, to its item page", async () => {
    listMyListingsMock.mockResolvedValue([
      mine({ id: "clx0item00000pen", state: "awaiting_review" }),
      mine({ id: "clx0item0000live", state: "live" }),
      mine({ id: "clx0item00000rej", state: "not_approved", reviewReason: "WEAPON" }),
    ]);

    const html = await renderFor({ communityId: COMMUNITY_ID });
    const itemLinks = [...html.matchAll(/href="([^"]*\/items\/[^"]*)"/g)].map((match) => match[1]);

    expect(itemLinks).toStrictEqual([
      `/c/${COMMUNITY_ID}/items/clx0item00000pen`,
      `/c/${COMMUNITY_ID}/items/clx0item0000live`,
      `/c/${COMMUNITY_ID}/items/clx0item00000rej`,
    ]);
  });

  it("renders the title and the admin's note as text, not HTML", async () => {
    listMyListingsMock.mockResolvedValue([
      mine({
        title: "<script>alert(1)</script>",
        state: "not_approved",
        reviewReason: "OTHER",
        reviewNote: '<img src=x onerror="alert(2)">',
      }),
    ]);

    const html = await renderFor({ communityId: COMMUNITY_ID });

    expect(html).not.toContain("<script>alert(1)");
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(2)&quot;&gt;");
  });
});
