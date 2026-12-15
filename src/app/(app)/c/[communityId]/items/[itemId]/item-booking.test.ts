import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ItemDetailContent } from "@/app/(app)/c/[communityId]/items/[itemId]/item-detail-content";
import type { CommunityAccessResult } from "@/server/auth/guards";
import type { ItemAvailabilityView } from "@/server/dal/availability";
import type { ItemBookingView } from "@/server/dal/loan-request-views";

// Static-markup tests of the US-5 parts of the item page: booked dates,
// the borrower's request form and request statuses, and the lender's pending
// requests. They show what each viewer is sent; they don't exercise browser
// interaction (no E2E tooling).

const { connectionMock } = vi.hoisted(() => ({ connectionMock: vi.fn(async () => {}) }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: connectionMock,
}));

const { getCommunityAccessMock, getItemAvailabilityMock, getItemBookingViewMock, notFoundMock } = vi.hoisted(() => ({
  getCommunityAccessMock: vi.fn<
    (input: { params: unknown; level: "member" | "admin"; callbackPath: string }) => Promise<{
      user: { id: string; name: string | null; image: string | null };
      access: CommunityAccessResult;
    }>
  >(),
  getItemAvailabilityMock: vi.fn<
    (user: { id: string }, input: { communityId: string; itemId: string }, today: string) => Promise<ItemAvailabilityView | null>
  >(),
  getItemBookingViewMock: vi.fn<
    (user: { id: string }, input: { communityId: string; itemId: string }, today: string) => Promise<ItemBookingView | null>
  >(),
  notFoundMock: vi.fn((): never => {
    throw new Error("NEXT_HTTP_ERROR_FALLBACK;404");
  }),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth/community-access", () => ({ getCommunityAccess: getCommunityAccessMock }));
vi.mock("@/server/dal/availability", () => ({ getItemAvailability: getItemAvailabilityMock }));
vi.mock("@/server/dal/loan-request-views", () => ({ getItemBookingView: getItemBookingViewMock }));
vi.mock("next/navigation", () => ({ notFound: notFoundMock }));
// The controls import Server Actions; they're never called while rendering.
vi.mock("@/app/(app)/c/[communityId]/items/[itemId]/actions", () => ({
  addBlockedRangeAction: vi.fn(),
  removeBlockedRangeAction: vi.fn(),
  reportListingAction: vi.fn(),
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

// No photos: these tests are about booking, and photos are covered in item-detail.test.ts (#58).
const ITEM: ItemAvailabilityView["item"] = {
  id: ITEM_ID,
  communityId: COMMUNITY_ID,
  title: "Cordless drill",
  description: "18V with two batteries",
  category: "TOOLS",
  condition: "GOOD",
  photos: [],
};

const MEMBER_VIEW: ItemAvailabilityView = {
  viewer: "member",
  item: ITEM,
  blocks: [{ id: "block-a", startDate: "2026-12-01", endDate: "2026-12-05" }],
};

const OWNER_VIEW = {
  viewer: "owner",
  listingState: "live",
  item: ITEM,
  blocks: [{ id: "block-a", startDate: "2026-12-01", endDate: "2026-12-05", note: null }],
} satisfies ItemAvailabilityView;

const EMPTY_BOOKING: ItemBookingView = { reserved: [], pendingRequests: [], myRequests: [] };

const MEMBER_BOOKING: ItemBookingView = {
  reserved: [{ startDate: "2026-12-08", endDate: "2026-12-10" }],
  pendingRequests: [],
  myRequests: [
    { id: "req-pending", startDate: "2026-12-12", endDate: "2026-12-13", status: "PENDING" },
    { id: "req-declined", startDate: "2026-12-15", endDate: "2026-12-16", status: "DECLINED" },
    { id: "req-approved", startDate: "2026-12-08", endDate: "2026-12-10", status: "APPROVED" },
  ],
};

const OWNER_BOOKING: ItemBookingView = {
  reserved: [{ startDate: "2026-12-08", endDate: "2026-12-10" }],
  pendingRequests: [
    { id: "req-bob", startDate: "2026-12-12", endDate: "2026-12-13", borrowerName: "Bob" },
    { id: "req-anon", startDate: "2026-12-14", endDate: "2026-12-14", borrowerName: null },
  ],
  myRequests: [],
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-27T12:00:00.000Z"));
  connectionMock.mockClear();
  getCommunityAccessMock.mockReset();
  getItemAvailabilityMock.mockReset();
  getItemBookingViewMock.mockReset();
  notFoundMock.mockClear();
  getCommunityAccessMock.mockResolvedValue({ user: SESSION_USER, access: ALLOW });
  getItemAvailabilityMock.mockResolvedValue(MEMBER_VIEW);
  getItemBookingViewMock.mockResolvedValue(MEMBER_BOOKING);
});

afterEach(() => {
  vi.useRealTimers();
});

function renderFor(params: unknown = PARAMS): Promise<string> {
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

/** The markup of the <section> labelled by the heading with this id. */
function section(html: string, headingId: string): string {
  const match = new RegExp(`<section[^>]*aria-labelledby="${headingId}"[^>]*>(.*?)</section>`).exec(html);
  return match ? match[1]! : "";
}

describe("ItemDetailContent (US-5): reading booking data", () => {
  it("reads the booking view for the session user, the authorized community and today's UTC date", async () => {
    await renderFor();

    expect(getItemBookingViewMock).toHaveBeenCalledWith(
      { id: SESSION_USER.id },
      { communityId: COMMUNITY_ID, itemId: ITEM_ID },
      "2026-11-27",
    );
  });

  it("doesn't read booking data when the item isn't visible", async () => {
    getItemAvailabilityMock.mockResolvedValue(null);

    await expect(renderFor()).rejects.toThrow("404");
    expect(getItemBookingViewMock).not.toHaveBeenCalled();
  });

  it("renders not-found when the booking view isn't available", async () => {
    getItemBookingViewMock.mockResolvedValue(null);

    await expect(renderFor()).rejects.toThrow("404");
    expect(notFoundMock).toHaveBeenCalledTimes(1);
  });
});

describe("ItemDetailContent (US-5): booked dates (AC2)", () => {
  it("lists approved-loan dates as booked inside the Unavailable dates section, alongside blocked dates", async () => {
    const availability = section(await renderFor(), "availability-heading");

    expect(text(availability)).toContain("Dec 1 – Dec 5, 2026");
    expect(availability).toMatch(/<ul[^>]*aria-labelledby="booked-heading"/);
    const booked = [...availability.matchAll(/<ul[^>]*aria-labelledby="booked-heading"[^>]*>(.*?)<\/ul>/g)]
      .flatMap((m) => [...m[1]!.matchAll(/<li\b[^>]*>(.*?)<\/li>/g)])
      .map((m) => text(m[1]!).trim());
    expect(booked).toEqual(["Dec 8 – Dec 10, 2026"]);
    expect(text(availability)).toMatch(/Booked/);
  });

  it("shows booked dates even when nothing is blocked", async () => {
    getItemAvailabilityMock.mockResolvedValue({ ...MEMBER_VIEW, blocks: [] });

    const availability = section(await renderFor(), "availability-heading");

    expect(text(availability)).toContain("No blocked dates");
    expect(text(availability)).toContain("Dec 8 – Dec 10, 2026");
  });

  it("shows the owner the same booked dates, with no borrower identity attached", async () => {
    getItemAvailabilityMock.mockResolvedValue(OWNER_VIEW);
    getItemBookingViewMock.mockResolvedValue(OWNER_BOOKING);

    const availability = section(await renderFor(), "availability-heading");

    expect(text(availability)).toContain("Dec 8 – Dec 10, 2026");
    expect(text(availability)).not.toContain("Bob");
  });

  it("adds no booked list when nothing is booked", async () => {
    getItemBookingViewMock.mockResolvedValue(EMPTY_BOOKING);

    const html = await renderFor();

    expect(html).not.toMatch(/aria-labelledby="booked-heading"/);
  });
});

describe("ItemDetailContent (US-5): borrower view", () => {
  it("offers the request form with the server's community and item IDs and today's date as the minimum", async () => {
    const html = await renderFor();

    const requestSection = section(html, "request-heading");
    expect(requestSection).toMatch(/<h2[^>]*id="request-heading"[^>]*>Request to borrow<\/h2>/);
    const inputs = tags(requestSection, "input");
    expect(inputs).toContainEqual(expect.objectContaining({ type: "hidden", name: "communityId", value: COMMUNITY_ID }));
    expect(inputs).toContainEqual(expect.objectContaining({ type: "hidden", name: "itemId", value: ITEM_ID }));
    expect(inputs.filter((input) => input.name === "startDate")).toEqual([
      expect.objectContaining({ type: "date", min: "2026-11-27", required: "" }),
    ]);
  });

  it("lists the borrower's own requests with their statuses (AC3: a declined request shows as Declined)", async () => {
    const mine = section(await renderFor(), "my-requests-heading");

    const rows = [...mine.matchAll(/<li\b[^>]*>(.*?)<\/li>/g)].map((m) => text(m[1]!).replace(/\s+/g, " ").trim());
    expect(rows).toEqual([
      "Dec 12 – Dec 13, 2026 Pending Message the lender",
      "Dec 15 – Dec 16, 2026 Declined Message the lender",
      "Dec 8 – Dec 10, 2026 Approved Message the lender",
    ]);
  });

  it("doesn't claim the borrower was notified: notification delivery isn't implemented (AC3 BLOCKED)", async () => {
    const html = await renderFor();

    expect(text(html)).not.toMatch(/notif|we('ve| have) (told|emailed|let you know)/i);
  });

  it("says so when the borrower hasn't requested the item", async () => {
    getItemBookingViewMock.mockResolvedValue({ ...MEMBER_BOOKING, myRequests: [] });

    const mine = section(await renderFor(), "my-requests-heading");

    expect(text(mine)).toContain("You haven't requested this item yet.");
  });

  it("shows no lender controls: no pending list, approve, decline or request IDs", async () => {
    const html = await renderFor();

    expect(html).not.toMatch(/id="pending-requests-heading"/);
    // Word boundaries: the borrower's own status labels "Approved" and
    // "Declined" are expected; Approve/Decline controls (including their
    // screen-reader text "Approve request …") are not.
    expect(text(html)).not.toMatch(/\b(Approve|Decline)\b/);
    expect(tags(html, "button")).toHaveLength(2); // the request form's submit and the US-8 "Report listing" submit
    expect(tags(html, "input").filter((input) => input.name === "requestId")).toEqual([]);
  });
});

describe("ItemDetailContent (US-5): owner view", () => {
  beforeEach(() => {
    getItemAvailabilityMock.mockResolvedValue(OWNER_VIEW);
    getItemBookingViewMock.mockResolvedValue(OWNER_BOOKING);
  });

  it("lists each pending request with its dates and the borrower's name, or 'A member' when there is none", async () => {
    const pending = section(await renderFor(), "pending-requests-heading");

    expect(pending).toMatch(/<h2[^>]*id="pending-requests-heading"[^>]*>Pending requests<\/h2>/);
    const rows = [...pending.matchAll(/<li\b[^>]*>(.*?)<\/li>/g)].map((m) => text(m[1]!));
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain("Dec 12 – Dec 13, 2026");
    expect(rows[0]).toContain("Bob");
    expect(rows[1]).toContain("Dec 14, 2026");
    expect(rows[1]).toContain("A member");
  });

  it("renders approve and decline forms per request, each carrying only the community and request IDs", async () => {
    const html = await renderFor();

    const requestIds = tags(section(html, "pending-requests-heading"), "input")
      .filter((input) => input.name === "requestId")
      .map((input) => input.value);
    expect(requestIds).toEqual(["req-bob", "req-bob", "req-anon", "req-anon"]);
    // One add form, one remove form for the block, and two per pending request.
    expect(tags(html, "form")).toHaveLength(1 + 1 + 2 * 2);
  });

  it("offers no request form and no 'Your requests' list on the owner's own item (AC4)", async () => {
    const html = await renderFor();

    expect(html).not.toMatch(/id="request-heading"/);
    expect(html).not.toMatch(/id="my-requests-heading"/);
    expect(tags(html, "input").filter((input) => input.name === "itemId")).toHaveLength(1); // the Block dates form only
  });

  it("says so when there are no pending requests", async () => {
    getItemBookingViewMock.mockResolvedValue({ ...OWNER_BOOKING, pendingRequests: [] });

    const pending = section(await renderFor(), "pending-requests-heading");

    expect(text(pending)).toContain("No pending requests.");
  });

  it("renders the borrower's name as text, not HTML", async () => {
    getItemBookingViewMock.mockResolvedValue({
      ...OWNER_BOOKING,
      pendingRequests: [{ id: "req-x", startDate: "2026-12-12", endDate: "2026-12-13", borrowerName: "<img src=x onerror=alert(1)>" }],
    });

    const html = await renderFor();

    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  });
});

describe("ItemDetailContent (US-5): identity fields", () => {
  it.each([
    ["the borrower view", MEMBER_VIEW, MEMBER_BOOKING],
    ["the owner view", OWNER_VIEW, OWNER_BOOKING],
  ] as const)("never sends identity or status fields to the browser in %s", async (_label, availability, booking) => {
    getItemAvailabilityMock.mockResolvedValue(availability);
    getItemBookingViewMock.mockResolvedValue(booking);

    const html = await renderFor();

    const names = tags(html, "input").map((input) => input.name);
    for (const forbidden of ["ownerId", "userId", "role", "borrowerId", "lenderId", "status", "recipientId"]) {
      expect(names).not.toContain(forbidden);
    }
    expect(html).not.toContain(SESSION_USER.id);
  });
});
