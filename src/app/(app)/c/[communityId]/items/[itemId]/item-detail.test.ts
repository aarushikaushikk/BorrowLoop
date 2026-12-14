import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ItemDetailContent } from "@/app/(app)/c/[communityId]/items/[itemId]/item-detail-content";
import type { CommunityAccessResult } from "@/server/auth/guards";
import type { ItemAvailabilityView } from "@/server/dal/availability";

// Static-markup tests of the server-rendered page content. They show what each
// viewer is sent; they don't exercise browser interaction (no E2E tooling).

// connection() only works inside a real Next.js request; it is a no-op here.
const { connectionMock } = vi.hoisted(() => ({ connectionMock: vi.fn(async () => {}) }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: connectionMock,
}));

const { getCommunityAccessMock, getItemAvailabilityMock, notFoundMock } = vi.hoisted(() => ({
  getCommunityAccessMock: vi.fn<
    (input: { params: unknown; level: "member" | "admin"; callbackPath: string }) => Promise<{
      user: { id: string; name: string | null; image: string | null };
      access: CommunityAccessResult;
    }>
  >(),
  getItemAvailabilityMock: vi.fn<
    (user: { id: string }, input: { communityId: string; itemId: string }, today: string) => Promise<ItemAvailabilityView | null>
  >(),
  notFoundMock: vi.fn((): never => {
    throw new Error("NEXT_HTTP_ERROR_FALLBACK;404");
  }),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth/community-access", () => ({ getCommunityAccess: getCommunityAccessMock }));
vi.mock("@/server/dal/availability", () => ({ getItemAvailability: getItemAvailabilityMock }));
vi.mock("next/navigation", () => ({ notFound: notFoundMock }));
// next/image needs the Next.js image config at runtime; a plain <img> keeps
// the src, alt and loading hint visible to the tests.
vi.mock("next/image", () => ({
  default: ({ src, alt, loading }: { src: string; alt: string; loading?: "eager" | "lazy" }) =>
    createElement("img", { src, alt, loading }),
}));
// The lender controls import the Server Actions; they're never called while rendering.
vi.mock("@/app/(app)/c/[communityId]/items/[itemId]/actions", () => ({
  addBlockedRangeAction: vi.fn(),
  removeBlockedRangeAction: vi.fn(),
  reportListingAction: vi.fn(),
}));
// US-5 harness: the page also reads booking data and renders the request and
// review controls. Mocked so these tests never reach a database client, with
// no bookings or requests so the US-3 assertions below see the same page.
vi.mock("@/server/dal/loan-request-views", () => ({
  getItemBookingView: vi.fn(async () => ({ reserved: [], pendingRequests: [], myRequests: [] })),
}));
vi.mock("@/app/(app)/c/[communityId]/loan-requests/actions", () => ({
  requestLoanAction: vi.fn(),
  approveLoanRequestAction: vi.fn(),
  declineLoanRequestAction: vi.fn(),
}));

const COMMUNITY_ID = "clx0community0001";
const ITEM_ID = "clx0item000000001";
const SESSION_USER = { id: "session-user-id", name: "Viewer", image: null };
const ALLOW = { decision: "allow", communityId: COMMUNITY_ID } as const;
const PARAMS = { communityId: COMMUNITY_ID, itemId: ITEM_ID };

const COVER_URL = "https://res.cloudinary.com/demo/image/upload/v1/items/cover.jpg";
const SIDE_URL = "https://res.cloudinary.com/demo/image/upload/v1/items/side.jpg";
const BACK_URL = "https://res.cloudinary.com/demo/image/upload/v1/items/back.jpg";

const ITEM: ItemAvailabilityView["item"] = {
  id: ITEM_ID,
  communityId: COMMUNITY_ID,
  title: "Cordless drill",
  description: "18V with two batteries",
  category: "TOOLS",
  condition: "GOOD",
  photos: [
    { url: COVER_URL, width: 800, height: 600 },
    { url: SIDE_URL, width: null, height: null },
    { url: BACK_URL, width: 400, height: 300 },
  ],
};

const MEMBER_VIEW: ItemAvailabilityView = {
  viewer: "member",
  item: ITEM,
  blocks: [
    { id: "block-a", startDate: "2026-12-01", endDate: "2026-12-05" },
    // Overlaps block-a and stays a separate entry.
    { id: "block-b", startDate: "2026-12-03", endDate: "2026-12-04" },
  ],
};

const OWNER_VIEW = {
  viewer: "owner",
  listingState: "live",
  item: ITEM,
  blocks: [
    { id: "block-a", startDate: "2026-12-01", endDate: "2026-12-05", note: "Away for a week" },
    { id: "block-b", startDate: "2026-12-03", endDate: "2026-12-04", note: null },
  ],
} satisfies ItemAvailabilityView;

const AWAITING_VIEW = { ...OWNER_VIEW, listingState: "awaiting_review" } satisfies ItemAvailabilityView;

const REJECTED_VIEW = {
  viewer: "owner",
  listingState: "not_approved",
  item: ITEM,
  review: { reason: "OTHER", note: "Tent poles are missing.\nPlease relist with all parts." },
} satisfies ItemAvailabilityView;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-27T12:00:00.000Z"));
  connectionMock.mockClear();
  getCommunityAccessMock.mockReset();
  getItemAvailabilityMock.mockReset();
  notFoundMock.mockClear();
  getCommunityAccessMock.mockResolvedValue({ user: SESSION_USER, access: ALLOW });
  getItemAvailabilityMock.mockResolvedValue(MEMBER_VIEW);
});

afterEach(() => {
  vi.useRealTimers();
});

function renderFor(params: unknown): Promise<string> {
  return ItemDetailContent({ params: Promise.resolve(params) }).then(renderToStaticMarkup);
}

/** Attributes of every `<tag …>` in the markup, in document order. */
function tags(html: string, tag: string): Record<string, string>[] {
  return [...html.matchAll(new RegExp(`<${tag}\\b([^>]*)>`, "g"))].map((match) =>
    Object.fromEntries([...match[1]!.matchAll(/([\w:-]+)(?:="([^"]*)")?/g)].map((a) => [a[1]!, a[2] ?? ""])),
  );
}

/** Visible text: tags removed and HTML entities React emits decoded. */
function text(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
}

describe("ItemDetailContent: route params and access", () => {
  it("waits for the request (connection) before checking access", async () => {
    const order: string[] = [];
    connectionMock.mockImplementationOnce(async () => {
      order.push("connection");
    });
    getCommunityAccessMock.mockImplementationOnce(async () => {
      order.push("getCommunityAccess");
      return { user: SESSION_USER, access: ALLOW };
    });

    await renderFor(PARAMS);

    expect(order).toEqual(["connection", "getCommunityAccess"]);
  });

  it.each([
    ["an invalid item ID", { communityId: COMMUNITY_ID, itemId: "../admin" }],
    ["an invalid community ID", { communityId: "a/b", itemId: ITEM_ID }],
    ["a missing item ID", { communityId: COMMUNITY_ID }],
    ["an extra ownerId param", { ...PARAMS, ownerId: "attacker" }],
  ])("renders not-found for %s before checking access or reading data", async (_label, params) => {
    await expect(renderFor(params)).rejects.toThrow("404");
    expect(notFoundMock).toHaveBeenCalledTimes(1);
    expect(getCommunityAccessMock).not.toHaveBeenCalled();
    expect(getItemAvailabilityMock).not.toHaveBeenCalled();
  });

  it("checks member access with only the community ID, returning to this item after sign-in", async () => {
    await renderFor(PARAMS);

    expect(getCommunityAccessMock).toHaveBeenCalledWith({
      params: { communityId: COMMUNITY_ID },
      level: "member",
      callbackPath: `/c/${COMMUNITY_ID}/items/${ITEM_ID}`,
    });
  });

  it("redirects signed-out visitors before reading the item", async () => {
    getCommunityAccessMock.mockRejectedValue(new Error("NEXT_REDIRECT:/sign-in"));

    await expect(renderFor(PARAMS)).rejects.toThrow("NEXT_REDIRECT");
    expect(getItemAvailabilityMock).not.toHaveBeenCalled();
  });

  it.each([
    ["not_found", { decision: "not_found" }],
    ["forbidden", { decision: "forbidden" }],
  ] as const)("renders not-found without reading the item when access is %s", async (_label, access) => {
    getCommunityAccessMock.mockResolvedValue({ user: SESSION_USER, access });

    await expect(renderFor(PARAMS)).rejects.toThrow("404");
    expect(notFoundMock).toHaveBeenCalledTimes(1);
    expect(getItemAvailabilityMock).not.toHaveBeenCalled();
  });

  it("reads the item for the session user, the authorized community, and today's UTC date", async () => {
    vi.setSystemTime(new Date("2026-11-27T23:59:59.000Z"));

    await renderFor(PARAMS);

    expect(getItemAvailabilityMock).toHaveBeenCalledWith(
      { id: SESSION_USER.id },
      { communityId: COMMUNITY_ID, itemId: ITEM_ID },
      "2026-11-27",
    );
  });

  it("renders not-found when the item is missing, a draft, or not visible to the user (including others' listings awaiting review)", async () => {
    getItemAvailabilityMock.mockResolvedValue(null);

    await expect(renderFor(PARAMS)).rejects.toThrow("404");
    expect(notFoundMock).toHaveBeenCalledTimes(1);
  });
});

describe("ItemDetailContent: borrower view", () => {
  it("shows the item's title, category, condition, and description", async () => {
    const html = await renderFor(PARAMS);

    expect(html).toMatch(/<h1[^>]*>Cordless drill<\/h1>/);
    expect(text(html)).toContain("Tools · Good");
    expect(text(html)).toContain("18V with two batteries");
  });

  it("lists blocked ranges under an Unavailable dates heading, keeping overlapping ranges separate", async () => {
    const html = await renderFor(PARAMS);

    expect(html).toMatch(/<h2[^>]*id="availability-heading"[^>]*>Unavailable dates<\/h2>/);
    expect(html).toMatch(/<ul[^>]*aria-labelledby="availability-heading"/);
    const items = [...html.matchAll(/<li\b[^>]*>(.*?)<\/li>/g)].map((m) => text(m[1]!).trim());
    expect(items).toEqual(["Dec 1 – Dec 5, 2026", "Dec 3 – Dec 4, 2026"]);
  });

  it("shows a truthful empty state when no dates are blocked", async () => {
    getItemAvailabilityMock.mockResolvedValue({ ...MEMBER_VIEW, blocks: [] });

    const html = await renderFor(PARAMS);

    expect(text(html)).toContain("No blocked dates");
    expect(html).not.toMatch(/<ul[^>]*aria-labelledby="availability-heading"/);
    // Approved-loan dates are listed separately as booked (US-5), so the page never claims open availability.
    expect(text(html)).not.toMatch(/available any day|always available/i);
  });

  it("shows the dates but no lender controls, notes, or owner details", async () => {
    const html = await renderFor(PARAMS);

    expect(text(html)).toContain("Dec 1 – Dec 5, 2026");
    // US-5: borrowers now get the request form; lender controls stay owner-only.
    expect(html).not.toMatch(/id="block-dates-heading"/);
    const inputNames = tags(html, "input").map((input) => input.name);
    expect(inputNames).not.toContain("availabilityId");
    expect(inputNames).not.toContain("note");
    expect(text(html)).not.toMatch(/Remove|Block dates|Private note/);
    expect(html).not.toContain("ownerId");
    expect(html).not.toContain(SESSION_USER.id);
  });

  it("renders item text as text, not HTML", async () => {
    getItemAvailabilityMock.mockResolvedValue({
      ...MEMBER_VIEW,
      item: { ...ITEM, title: "<script>alert(1)</script>", description: "<b>bold</b>" },
    });

    const html = await renderFor(PARAMS);

    expect(html).not.toContain("<script>alert(1)");
    expect(html).not.toContain("<b>bold");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });

  it("shows the cover photo first and the other photos after it, in order, each with alt text", async () => {
    const html = await renderFor(PARAMS);

    expect(tags(html, "img").map((img) => [img.src, img.alt])).toEqual([
      [COVER_URL, "Photo of Cordless drill"],
      [SIDE_URL, "Photo 2 of Cordless drill"],
      [BACK_URL, "Photo 3 of Cordless drill"],
    ]);
  });

  it("loads the cover photo eagerly (it's the largest paint) and leaves the thumbnails lazy", async () => {
    const html = await renderFor(PARAMS);

    expect(tags(html, "img").map((img) => img.loading)).toEqual(["eager", undefined, undefined]);
  });

  it("shows the cover alone, with no thumbnail row, when the listing has one photo", async () => {
    getItemAvailabilityMock.mockResolvedValue({ ...MEMBER_VIEW, item: { ...ITEM, photos: [ITEM.photos[0]!] } });

    const html = await renderFor(PARAMS);

    expect(tags(html, "img").map((img) => [img.src, img.alt])).toEqual([[COVER_URL, "Photo of Cordless drill"]]);
  });

  it("shows a No photo placeholder when the listing has no photos", async () => {
    getItemAvailabilityMock.mockResolvedValue({ ...MEMBER_VIEW, item: { ...ITEM, photos: [] } });

    const html = await renderFor(PARAMS);

    expect(tags(html, "img")).toEqual([]);
    expect(text(html)).toContain("No photo");
  });

  it("puts the title into the alt text as text, not HTML", async () => {
    getItemAvailabilityMock.mockResolvedValue({ ...MEMBER_VIEW, item: { ...ITEM, title: '"><script>x</script>' } });

    const html = await renderFor(PARAMS);

    expect(html).not.toContain("<script>x");
  });

  it("shows no review banner or review details to other members", async () => {
    const html = await renderFor(PARAMS);

    expect(text(html)).not.toMatch(/Awaiting review|Not approved|Reason:/);
    expect(html).not.toContain('role="status"');
  });
});

describe("ItemDetailContent: owner view", () => {
  beforeEach(() => {
    getItemAvailabilityMock.mockResolvedValue(OWNER_VIEW);
  });

  it("shows each blocked range with its private note", async () => {
    const html = await renderFor(PARAMS);

    const items = [...html.matchAll(/<li\b[^>]*>(.*?)<\/li>/g)].map((m) => text(m[1]!));
    expect(items).toHaveLength(2);
    expect(items[0]).toContain("Dec 1 – Dec 5, 2026");
    expect(items[0]).toContain("Away for a week");
    expect(items[1]).toContain("Dec 3 – Dec 4, 2026");
  });

  it("renders the add form with the server's community and item IDs and today's date as the minimum", async () => {
    const html = await renderFor(PARAMS);

    expect(html).toMatch(/<h2[^>]*>Block dates<\/h2>/);
    const inputs = tags(html, "input");
    expect(inputs).toContainEqual(expect.objectContaining({ type: "hidden", name: "itemId", value: ITEM_ID }));
    expect(inputs.filter((input) => input.name === "startDate")).toEqual([
      expect.objectContaining({ type: "date", min: "2026-11-27", required: "" }),
    ]);
    expect(inputs.filter((input) => input.name === "endDate")).toEqual([
      expect.objectContaining({ type: "date", min: "2026-11-27", required: "" }),
    ]);
  });

  it("renders one remove form per block, each carrying only its block ID and the community ID", async () => {
    const html = await renderFor(PARAMS);

    const blockIds = tags(html, "input")
      .filter((input) => input.name === "availabilityId")
      .map((input) => input.value);
    expect(blockIds).toEqual(["block-a", "block-b"]);
    // One add form plus one remove form per block.
    expect(tags(html, "form")).toHaveLength(3);
  });

  it("never sends identity or role fields to the browser", async () => {
    const html = await renderFor(PARAMS);

    const names = tags(html, "input").map((input) => input.name);
    expect(names).toContain("communityId");
    for (const forbidden of ["ownerId", "userId", "role", "borrowerId", "lenderId"]) {
      expect(names).not.toContain(forbidden);
    }
  });

  it("shows the empty state and still offers the add form when no dates are blocked", async () => {
    getItemAvailabilityMock.mockResolvedValue({ ...OWNER_VIEW, blocks: [] });

    const html = await renderFor(PARAMS);

    expect(text(html)).toContain("No blocked dates");
    expect(tags(html, "form")).toHaveLength(1);
  });

  it("renders the private note as text, not HTML", async () => {
    getItemAvailabilityMock.mockResolvedValue({
      ...OWNER_VIEW,
      blocks: [{ id: "block-a", startDate: "2026-12-01", endDate: "2026-12-05", note: "<img src=x onerror=alert(1)>" }],
    });

    const html = await renderFor(PARAMS);

    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  });
});

describe("ItemDetailContent: owner view of a live listing", () => {
  it("shows no awaiting-review banner", async () => {
    getItemAvailabilityMock.mockResolvedValue(OWNER_VIEW);

    const html = await renderFor(PARAMS);

    expect(text(html)).not.toMatch(/Awaiting review|Not approved/);
  });
});

describe("ItemDetailContent: owner view of a listing awaiting review (#58)", () => {
  beforeEach(() => {
    getItemAvailabilityMock.mockResolvedValue(AWAITING_VIEW);
  });

  it("shows a status banner saying it's awaiting review and only the owner can see it", async () => {
    const html = await renderFor(PARAMS);

    const banner = html.match(/<[a-z]+\b[^>]*role="status"[^>]*>([\s\S]*?)<\/(?:div|p|section)>/);
    expect(banner).not.toBeNull();
    expect(text(banner![1]!)).toMatch(/Awaiting review/);
    expect(text(banner![1]!)).toMatch(/only you can see this listing/i);
  });

  it("still lists the blocks with notes and offers the add form and one remove form per block", async () => {
    const html = await renderFor(PARAMS);

    expect(text(html)).toContain("Away for a week");
    expect(html).toMatch(/<h2[^>]*>Block dates<\/h2>/);
    expect(tags(html, "form")).toHaveLength(3);
    expect(
      tags(html, "input")
        .filter((input) => input.name === "availabilityId")
        .map((input) => input.value),
    ).toEqual(["block-a", "block-b"]);
  });

  it("shows its photos", async () => {
    const html = await renderFor(PARAMS);

    expect(tags(html, "img").map((img) => img.src)).toEqual([COVER_URL, SIDE_URL, BACK_URL]);
  });

  it("never sends identity or role fields to the browser", async () => {
    const html = await renderFor(PARAMS);

    const names = tags(html, "input").map((input) => input.name);
    for (const forbidden of ["ownerId", "userId", "role", "status", "borrowerId", "lenderId"]) {
      expect(names).not.toContain(forbidden);
    }
  });
});

describe("ItemDetailContent: owner view of a rejected listing (#58)", () => {
  beforeEach(() => {
    getItemAvailabilityMock.mockResolvedValue(REJECTED_VIEW);
  });

  it("shows that it wasn't approved, with the reason label and the admin's note", async () => {
    const html = await renderFor(PARAMS);

    expect(text(html)).toContain("Not approved");
    expect(text(html)).toContain("Reason: Other");
    expect(text(html)).toContain("Tent poles are missing.");
    expect(text(html)).toContain("Please relist with all parts.");
  });

  it("is read-only: no forms, inputs, blocked dates or block controls", async () => {
    const html = await renderFor(PARAMS);

    expect(html).not.toContain("<form");
    expect(html).not.toContain("<input");
    expect(html).not.toContain('id="availability-heading"');
    expect(text(html)).not.toMatch(/Block dates|Remove|Unavailable dates|No blocked dates/);
  });

  it("still shows the item's details and photos", async () => {
    const html = await renderFor(PARAMS);

    expect(html).toMatch(/<h1[^>]*>Cordless drill<\/h1>/);
    expect(tags(html, "img").map((img) => img.src)).toEqual([COVER_URL, SIDE_URL, BACK_URL]);
  });

  it("leaves out the reason and note lines when the listing has neither", async () => {
    getItemAvailabilityMock.mockResolvedValue({ ...REJECTED_VIEW, review: { reason: null, note: null } });

    const html = await renderFor(PARAMS);

    expect(text(html)).toContain("Not approved");
    expect(text(html)).not.toContain("Reason:");
  });

  it("renders the admin's note as text, not HTML", async () => {
    getItemAvailabilityMock.mockResolvedValue({
      ...REJECTED_VIEW,
      review: { reason: "OTHER", note: "<img src=x onerror=alert(1)>" },
    });

    const html = await renderFor(PARAMS);

    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  });
});
