import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CommunityAdminContent } from "@/app/(app)/c/[communityId]/admin/community-admin-content";
import { REVIEW_REASON_CODES, REVIEW_REASON_LABELS } from "@/lib/items/review-reasons";
import type { CommunityAccessResult } from "@/server/auth/guards";
import type { PendingListing } from "@/server/dal/listing-review";

// connection() only works inside a real Next.js request; it is a no-op here.
const { connectionMock } = vi.hoisted(() => ({ connectionMock: vi.fn(async () => {}) }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: connectionMock,
}));

const { getCommunityAccessMock, getAdministeredMock, notFoundMock, listPendingMock } = vi.hoisted(() => ({
  getCommunityAccessMock: vi.fn<
    (input: { params: unknown; level: "member" | "admin"; callbackPath: string }) => Promise<{
      user: { id: string; name: string | null; image: string | null };
      access: CommunityAccessResult;
    }>
  >(),
  getAdministeredMock: vi.fn<(user: { id: string }, communityId: string) => Promise<{ id: string; name: string } | null>>(),
  notFoundMock: vi.fn((): never => {
    throw new Error("NEXT_HTTP_ERROR_FALLBACK;404");
  }),
  listPendingMock: vi.fn<(user: { id: string }, communityId: string) => Promise<PendingListing[]>>(),
}));

vi.mock("@/server/auth/community-access", () => ({ getCommunityAccess: getCommunityAccessMock }));
vi.mock("@/server/dal/memberships", () => ({ getAdministeredCommunity: getAdministeredMock }));
vi.mock("next/navigation", () => ({ notFound: notFoundMock }));
vi.mock("@/server/dal/listing-review", () => ({ listPendingListings: listPendingMock, reviewListing: vi.fn() }));
// Imported by the review form's Server Action; never called while rendering.
vi.mock("next/cache", () => ({ refresh: vi.fn() }));
// next/image needs the Next.js image config at runtime; a plain <img> keeps
// the src and alt visible to the tests.
vi.mock("next/image", () => ({
  default: ({ src, alt }: { src: string; alt: string }) => createElement("img", { src, alt }),
}));

const COMMUNITY_ID = "clx0community0001";
const SESSION_USER = { id: "session-user-id", name: "Admin", image: null };

beforeEach(() => {
  connectionMock.mockClear();
  getCommunityAccessMock.mockReset();
  getAdministeredMock.mockReset();
  notFoundMock.mockClear();
  getCommunityAccessMock.mockResolvedValue({ user: SESSION_USER, access: { decision: "allow", communityId: COMMUNITY_ID } });
  getAdministeredMock.mockResolvedValue({ id: COMMUNITY_ID, name: "Alpha Hall" });
  listPendingMock.mockReset();
  listPendingMock.mockResolvedValue([]);
});

function renderFor(params: unknown) {
  return CommunityAdminContent({ params: Promise.resolve(params) }).then(renderToStaticMarkup);
}

describe("CommunityAdminContent", () => {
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

  it("checks admin-level access, returning to the admin page after sign-in", async () => {
    await renderFor({ communityId: COMMUNITY_ID });

    expect(getCommunityAccessMock).toHaveBeenCalledWith({
      params: { communityId: COMMUNITY_ID },
      level: "admin",
      callbackPath: `/c/${COMMUNITY_ID}/admin`,
    });
  });

  it("uses /communities as the return path for an invalid community ID", async () => {
    getCommunityAccessMock.mockResolvedValue({ user: SESSION_USER, access: { decision: "not_found" } });

    await expect(renderFor({ communityId: "bad id" })).rejects.toThrow("404");
    expect(getCommunityAccessMock).toHaveBeenCalledWith(expect.objectContaining({ callbackPath: "/communities" }));
  });

  it("redirects signed-out visitors before reading anything", async () => {
    getCommunityAccessMock.mockRejectedValue(new Error("NEXT_REDIRECT"));

    await expect(renderFor({ communityId: COMMUNITY_ID })).rejects.toThrow("NEXT_REDIRECT");
    expect(getAdministeredMock).not.toHaveBeenCalled();
    expect(listPendingMock).not.toHaveBeenCalled();
  });

  it("renders not-found for non-members without reading the community", async () => {
    getCommunityAccessMock.mockResolvedValue({ user: SESSION_USER, access: { decision: "not_found" } });

    await expect(renderFor({ communityId: COMMUNITY_ID })).rejects.toThrow("404");
    expect(getAdministeredMock).not.toHaveBeenCalled();
    expect(listPendingMock).not.toHaveBeenCalled();
  });

  it("shows a fixed access-denied notice to members, with no community data", async () => {
    getCommunityAccessMock.mockResolvedValue({ user: SESSION_USER, access: { decision: "forbidden" } });

    const html = await renderFor({ communityId: COMMUNITY_ID });

    expect(html).toContain("Only community admins can open this page.");
    expect(html).not.toContain("Alpha Hall");
    expect(html).not.toContain(COMMUNITY_ID);
    expect(getAdministeredMock).not.toHaveBeenCalled();
    expect(listPendingMock).not.toHaveBeenCalled();
  });

  it("shows the admin page for the session user and validated community ID", async () => {
    const html = await renderFor({ communityId: COMMUNITY_ID, userId: "attacker-chosen-id" });

    expect(getAdministeredMock).toHaveBeenCalledWith({ id: SESSION_USER.id }, COMMUNITY_ID);
    expect(html).toMatch(/<h1[^>]*>Alpha Hall<\/h1>/);
    expect(html).toContain("Community admin");
  });

  it("renders not-found if the admin role disappears between the check and the read", async () => {
    getAdministeredMock.mockResolvedValue(null);

    await expect(renderFor({ communityId: COMMUNITY_ID })).rejects.toThrow("404");
  });

  it("renders the community name as text, not HTML", async () => {
    getAdministeredMock.mockResolvedValue({ id: COMMUNITY_ID, name: "<script>alert(1)</script>" });

    const html = await renderFor({ communityId: COMMUNITY_ID });

    expect(html).not.toContain("<script>alert(1)");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });
});

// US-2 admin review queue (AC4, AC5). Times are relative to a fixed "now".
const NOW = new Date("2026-12-06T10:00:00Z");
const HOUR_MS = 60 * 60 * 1000;

function hoursAgo(hours: number): Date {
  return new Date(NOW.getTime() - hours * HOUR_MS);
}

function pending(overrides: Partial<PendingListing> = {}): PendingListing {
  return {
    id: "clx0item00000001",
    title: "Cordless drill",
    description: "18V cordless drill with two batteries.",
    category: "TOOLS",
    condition: "GOOD",
    submittedAt: hoursAgo(2),
    ownerName: "Mo",
    isOwn: false,
    photo: { url: "https://res.cloudinary.com/demo/image/upload/v1/drill.png", width: 1200, height: 900 },
    ...overrides,
  };
}

/** The queue items, one string of markup each, in order. */
function queueItems(html: string): string[] {
  // Split on <li> tags only: React also emits <link rel="preload"> for images.
  return html
    .split(/<li[\s>]/)
    .slice(1)
    .map((part) => part.split("</li>")[0] ?? "");
}

describe("CommunityAdminContent review queue", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("loads the queue for the session user and the guard's validated community ID", async () => {
    await renderFor({ communityId: COMMUNITY_ID, userId: "attacker-chosen-id" });

    expect(listPendingMock).toHaveBeenCalledTimes(1);
    expect(listPendingMock).toHaveBeenCalledWith({ id: SESSION_USER.id }, COMMUNITY_ID);
  });

  it("shows the heading and the empty state when nothing is waiting", async () => {
    const html = await renderFor({ communityId: COMMUNITY_ID });

    expect(html).toMatch(/<h2[^>]*>Listings awaiting review<\/h2>/);
    expect(html).toContain("No listings are waiting for review.");
    expect(queueItems(html)).toHaveLength(0);
  });

  it("lists items oldest first, with wait times, the over-24h badge on the old item only, and the count line", async () => {
    listPendingMock.mockResolvedValue([
      pending({ id: "clx0item0000old", title: "Old drill", submittedAt: hoursAgo(26.5) }),
      pending({ id: "clx0item0000new", title: "New tent", submittedAt: hoursAgo(2) }),
    ]);

    const html = await renderFor({ communityId: COMMUNITY_ID });
    const [oldItem = "", newItem = ""] = queueItems(html);

    expect(html).toContain("2 waiting · 1 over 24h");
    expect(oldItem).toContain("Old drill");
    expect(oldItem).toContain("Waiting 26 hours");
    expect(oldItem).toContain("Waiting over 24h");
    expect(newItem).toContain("New tent");
    expect(newItem).toContain("Waiting 2 hours");
    expect(newItem).not.toContain("Waiting over 24h");
    expect(html).not.toContain("No listings are waiting for review.");
  });

  it("doesn't badge an item that has waited exactly 24 hours", async () => {
    listPendingMock.mockResolvedValue([pending({ submittedAt: hoursAgo(24) })]);

    const html = await renderFor({ communityId: COMMUNITY_ID });

    expect(html).toContain("Waiting 24 hours");
    expect(html).not.toContain("Waiting over 24h");
    expect(html).toContain("1 waiting · 0 over 24h");
  });

  it.each([
    ["less than an hour", 0.5, "Waiting less than an hour"],
    ["exactly one hour", 1, "Waiting 1 hour"],
  ])("words a wait of %s as text", async (_label, hours, text) => {
    listPendingMock.mockResolvedValue([pending({ submittedAt: hoursAgo(hours) })]);

    expect(await renderFor({ communityId: COMMUNITY_ID })).toContain(text);
  });

  it("shows each listing's details, the lender's name, and labels for category and condition", async () => {
    listPendingMock.mockResolvedValue([pending({ category: "BABY_KIDS", condition: "LIKE_NEW" })]);

    const [item = ""] = queueItems(await renderFor({ communityId: COMMUNITY_ID }));

    expect(item).toContain("Cordless drill");
    expect(item).toContain("18V cordless drill with two batteries.");
    expect(item).toContain("Listed by Mo");
    expect(item).toContain("Baby &amp; kids");
    expect(item).toContain("Like new");
  });

  // Review Focus 4.
  it("shows 'A member' when the lender has no name", async () => {
    listPendingMock.mockResolvedValue([pending({ ownerName: null })]);

    const [item = ""] = queueItems(await renderFor({ communityId: COMMUNITY_ID }));

    expect(item).toContain("Listed by A member");
  });

  it("shows the cover photo from its stored URL", async () => {
    listPendingMock.mockResolvedValue([pending()]);

    const [item = ""] = queueItems(await renderFor({ communityId: COMMUNITY_ID }));

    expect(item).toMatch(/<img[^>]*src="https:\/\/res\.cloudinary\.com\/demo\/image\/upload\/v1\/drill\.png"/);
    expect(item).toMatch(/<img[^>]*alt="Photo of Cordless drill"/);
    expect(item).not.toContain("No photo");
  });

  // Review Focus 3.
  it("shows a 'No photo' placeholder, and no image, for a listing without a photo", async () => {
    listPendingMock.mockResolvedValue([pending({ photo: null })]);

    const [item = ""] = queueItems(await renderFor({ communityId: COMMUNITY_ID }));

    expect(item).toContain("No photo");
    expect(item).not.toContain("<img");
  });

  it("labels the admin's own listing and still offers Approve and Reject", async () => {
    listPendingMock.mockResolvedValue([pending({ isOwn: true, ownerName: "Admin" })]);

    const [item = ""] = queueItems(await renderFor({ communityId: COMMUNITY_ID }));

    expect(item).toContain("Your listing");
    // Attribute order isn't fixed (React renders a form button's name last).
    const buttons = [...item.matchAll(/<button([^>]*)>([^<]*)<\/button>/g)].map(([, attrs = "", text]) => ({
      text,
      name: /name="([^"]*)"/.exec(attrs)?.[1],
      value: /value="([^"]*)"/.exec(attrs)?.[1],
    }));
    expect(buttons).toStrictEqual([
      { text: "Approve", name: "decision", value: "approve" },
      { text: "Reject", name: "decision", value: "reject" },
    ]);
  });

  it("doesn't label other members' listings as the admin's own", async () => {
    listPendingMock.mockResolvedValue([pending()]);

    expect(await renderFor({ communityId: COMMUNITY_ID })).not.toContain("Your listing");
  });

  it("gives each listing a review form that submits only the community, the item, a reason and a note", async () => {
    listPendingMock.mockResolvedValue([pending({ id: "clx0item0000abc" })]);

    const [item = ""] = queueItems(await renderFor({ communityId: COMMUNITY_ID }));
    const names = [...item.matchAll(/name="([^"]+)"/g)].map((match) => match[1]);

    expect(new Set(names)).toStrictEqual(new Set(["communityId", "itemId", "reason", "note", "decision"]));
    expect(item).toMatch(/<input[^>]*type="hidden"[^>]*name="communityId"[^>]*value="clx0community0001"/);
    expect(item).toMatch(/<input[^>]*type="hidden"[^>]*name="itemId"[^>]*value="clx0item0000abc"/);
    expect(item).toMatch(/<textarea[^>]*name="note"[^>]*maxLength="500"/);
  });

  it("offers every rejection reason, by its label", async () => {
    listPendingMock.mockResolvedValue([pending()]);

    const [item = ""] = queueItems(await renderFor({ communityId: COMMUNITY_ID }));

    for (const code of REVIEW_REASON_CODES) {
      expect(item).toContain(`<option value="${code}">${REVIEW_REASON_LABELS[code]}</option>`);
    }
  });

  it("renders listing text and the lender's name as text, not HTML", async () => {
    listPendingMock.mockResolvedValue([
      pending({
        title: "<script>alert(1)</script>",
        description: '<img src=x onerror="alert(2)">',
        ownerName: "<b>Mo</b>",
      }),
    ]);

    const html = await renderFor({ communityId: COMMUNITY_ID });

    expect(html).not.toContain("<script>alert(1)");
    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain("<b>Mo");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("&lt;b&gt;Mo&lt;/b&gt;");
  });
});
