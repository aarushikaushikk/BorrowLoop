import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { listItems } from "@/test/markup";
import type { NotificationView } from "@/server/dal/notifications";

// connection() only works inside a real Next.js request; it is a no-op here.
const { connectionMock } = vi.hoisted(() => ({ connectionMock: vi.fn(async () => {}) }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: connectionMock,
}));

const { requireUserMock, listNotificationsMock } = vi.hoisted(() => ({
  requireUserMock: vi.fn<
    (callbackPath?: unknown) => Promise<{ id: string; name: string | null; image: string | null }>
  >(),
  listNotificationsMock: vi.fn<(user: { id: string }) => Promise<NotificationView[]>>(),
}));

vi.mock("@/server/auth/session", () => ({ requireUser: requireUserMock }));
vi.mock("@/server/dal/notifications", () => ({ listNotifications: listNotificationsMock }));
// The client component that marks notifications read on open, replaced by a
// marker so the markup shows whether it rendered and with which time.
vi.mock("@/app/(app)/notifications/mark-notifications-read", () => ({
  MarkNotificationsRead: ({ upTo }: { upTo: string }) => createElement("span", { "data-mark-read-up-to": upTo }),
}));

import { NotificationsContent } from "@/app/(app)/notifications/notifications-content";

// #57: the /notifications page. Each notice links to where the user acts on it.

const SESSION_USER = { id: "session-user-id", name: "Lee", image: null };
const COMMUNITY = { id: "clx0community0001", name: "Dorm A" };
const NEWEST = new Date("2026-12-08T11:00:00.000Z");
const OLDER = new Date("2026-12-08T09:00:00.000Z");

function approved(overrides: Partial<NotificationView> = {}): NotificationView {
  return {
    id: "notification-approved",
    kind: "listing_approved",
    createdAt: NEWEST,
    read: false,
    community: COMMUNITY,
    listing: { id: "clx0item00000001", title: "Cordless drill" },
    ...overrides,
  } as NotificationView;
}

function rejected(listing: Partial<{ reason: string | null; note: string | null; title: string }> = {}): NotificationView {
  return {
    id: "notification-rejected",
    kind: "listing_rejected",
    createdAt: NEWEST,
    read: false,
    community: COMMUNITY,
    listing: { id: "clx0item00000002", title: "Camping stove", reason: "PHOTO_UNCLEAR", note: "Too dark to see.", ...listing },
  } as NotificationView;
}

function submitted(listing: Partial<{ lenderName: string | null; awaitingReview: boolean }> = {}): NotificationView {
  return {
    id: "notification-submitted",
    kind: "listing_submitted",
    createdAt: NEWEST,
    read: false,
    community: COMMUNITY,
    listing: { id: "clx0item00000003", title: "Projector", lenderName: "Sam", awaitingReview: true, ...listing },
  } as NotificationView;
}

function declined(listing: Partial<{ title: string }> = {}, request: Partial<{ startDate: Date; endDate: Date }> = {}): NotificationView {
  return {
    id: "notification-declined",
    kind: "loan_request_declined",
    createdAt: NEWEST,
    read: false,
    community: COMMUNITY,
    listing: { id: "clx0item00000004", title: "Ladder", ...listing },
    request: {
      id: "clx0request000001",
      startDate: new Date("2030-06-10T00:00:00.000Z"),
      endDate: new Date("2030-06-12T00:00:00.000Z"),
      ...request,
    },
  } as NotificationView;
}

/** Renders the page content to markup. */
function render() {
  return NotificationsContent().then(renderToStaticMarkup);
}

/** Markup with tags removed and whitespace collapsed, for reading sentences. */
function text(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

beforeEach(() => {
  connectionMock.mockClear();
  requireUserMock.mockReset();
  listNotificationsMock.mockReset();
  requireUserMock.mockResolvedValue(SESSION_USER);
  listNotificationsMock.mockResolvedValue([]);
});

describe("NotificationsContent access", () => {
  it("waits for the request, then requires a session, returning to /notifications after sign-in", async () => {
    const order: string[] = [];
    connectionMock.mockImplementationOnce(async () => {
      order.push("connection");
    });
    requireUserMock.mockImplementationOnce(async () => {
      order.push("requireUser");
      return SESSION_USER;
    });

    await render();

    expect(order).toStrictEqual(["connection", "requireUser"]);
    expect(requireUserMock).toHaveBeenCalledWith("/notifications");
  });

  it("reads nothing when the user isn't signed in", async () => {
    requireUserMock.mockRejectedValue(new Error("NEXT_REDIRECT:/sign-in?callbackUrl=%2Fnotifications"));

    await expect(render()).rejects.toThrow("NEXT_REDIRECT");
    expect(listNotificationsMock).not.toHaveBeenCalled();
  });

  it("lists notifications for the session user's id only", async () => {
    await render();

    expect(listNotificationsMock).toHaveBeenCalledTimes(1);
    expect(listNotificationsMock).toHaveBeenCalledWith({ id: SESSION_USER.id });
  });
});

describe("NotificationsContent with no notifications", () => {
  it("shows the heading and an empty state, and marks nothing read", async () => {
    const html = await render();

    expect(html).toContain("<h1");
    expect(text(html)).toContain("Notifications");
    expect(text(html)).toContain("No notifications yet.");
    expect(html).not.toContain("data-mark-read-up-to");
  });
});

describe("NotificationsContent for a lender", () => {
  it("says an approved listing is live, linking to My listings in that community", async () => {
    listNotificationsMock.mockResolvedValue([approved()]);

    const [item = ""] = listItems(await render());

    expect(text(item)).toContain("Your listing Cordless drill in Dorm A was approved and is now live.");
    expect(item).toContain(`href="/c/${COMMUNITY.id}/my-listings"`);
  });

  it("says a rejected listing was not approved, with the reason label and the admin's note", async () => {
    listNotificationsMock.mockResolvedValue([rejected()]);

    const [item = ""] = listItems(await render());

    expect(text(item)).toContain("Your listing Camping stove in Dorm A was not approved.");
    expect(text(item)).toContain("Reason: Photo unclear");
    expect(text(item)).toContain("Too dark to see.");
    expect(item).toContain(`href="/c/${COMMUNITY.id}/my-listings"`);
  });

  it("leaves out the reason and note lines when there are none", async () => {
    listNotificationsMock.mockResolvedValue([rejected({ reason: null, note: null })]);

    const [item = ""] = listItems(await render());

    expect(text(item)).toContain("was not approved.");
    expect(text(item)).not.toContain("Reason:");
  });

  it("renders the title and note as plain text, never HTML", async () => {
    listNotificationsMock.mockResolvedValue([
      rejected({ title: "<img src=x onerror=alert(1)>", note: "<script>alert(1)</script>" }),
    ]);

    const html = await render();

    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });
});

describe("NotificationsContent for an admin", () => {
  it("says who submitted which listing, linking to that community's review queue", async () => {
    listNotificationsMock.mockResolvedValue([submitted()]);

    const [item = ""] = listItems(await render());

    expect(text(item)).toContain("Sam submitted Projector for review in Dorm A.");
    expect(item).toContain(`href="/c/${COMMUNITY.id}/admin"`);
    expect(text(item)).not.toContain("Already reviewed");
  });

  it("notes when the listing has already been reviewed", async () => {
    listNotificationsMock.mockResolvedValue([submitted({ awaitingReview: false })]);

    const [item = ""] = listItems(await render());

    expect(text(item)).toContain("Already reviewed");
  });

  it("names the lender 'A member' when they have no name", async () => {
    listNotificationsMock.mockResolvedValue([submitted({ lenderName: null })]);

    const [item = ""] = listItems(await render());

    expect(text(item)).toContain("A member submitted Projector for review in Dorm A.");
  });
});

describe("NotificationsContent read state", () => {
  it("labels unread notifications New, in the order given", async () => {
    listNotificationsMock.mockResolvedValue([
      approved({ id: "n-unread", read: false }),
      approved({ id: "n-read", read: true, createdAt: OLDER }),
    ]);

    const [unread = "", read = ""] = listItems(await render());

    expect(text(unread)).toContain("New");
    expect(text(read)).not.toContain("New");
  });

  it("marks notifications read up to the newest one shown, when any are unread", async () => {
    listNotificationsMock.mockResolvedValue([
      approved({ id: "n-newest", read: false, createdAt: NEWEST }),
      approved({ id: "n-older", read: true, createdAt: OLDER }),
    ]);

    const html = await render();

    expect(html).toContain(`data-mark-read-up-to="${NEWEST.toISOString()}"`);
  });

  it("doesn't mark anything when every notification is already read", async () => {
    listNotificationsMock.mockResolvedValue([approved({ read: true })]);

    const html = await render();

    expect(html).not.toContain("data-mark-read-up-to");
  });
});

// US-5 AC3 (#11): the borrower sees that the lender declined their request.
describe("NotificationsContent for a borrower", () => {
  it("says which request was declined, with the item, community and dates, linking to the item", async () => {
    listNotificationsMock.mockResolvedValue([declined()]);

    const [item = ""] = listItems(await render());

    expect(text(item)).toContain("Your request to borrow Ladder in Dorm A for Jun 10 – Jun 12, 2030 was declined.");
    expect(item).toContain(`href="/c/${COMMUNITY.id}/items/clx0item00000004"`);
  });

  it("shows a one-day request as a single date", async () => {
    const day = new Date("2030-06-10T00:00:00.000Z");
    listNotificationsMock.mockResolvedValue([declined({}, { startDate: day, endDate: day })]);

    const [item = ""] = listItems(await render());

    expect(text(item)).toContain("for Jun 10, 2030 was declined.");
  });

  it("renders the title as plain text, never HTML", async () => {
    listNotificationsMock.mockResolvedValue([declined({ title: "<script>alert(1)</script>" })]);

    const html = await render();

    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });

  it("lists a decline alongside listing notices, in the order given", async () => {
    listNotificationsMock.mockResolvedValue([declined(), approved({ createdAt: OLDER })]);

    const items = listItems(await render());

    expect(items).toHaveLength(2);
    expect(text(items[0] ?? "")).toContain("was declined.");
    expect(text(items[1] ?? "")).toContain("was approved and is now live.");
  });
});
