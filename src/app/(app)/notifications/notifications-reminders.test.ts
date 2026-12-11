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
vi.mock("@/app/(app)/notifications/mark-notifications-read", () => ({
  MarkNotificationsRead: ({ upTo }: { upTo: string }) => createElement("span", { "data-mark-read-up-to": upTo }),
}));

import { NotificationsContent } from "@/app/(app)/notifications/notifications-content";

// US-6 AC2 (#12): the borrower sees the "due tomorrow" reminder on
// /notifications, linking to their loans.

const COMMUNITY = { id: "clx0community0001", name: "Dorm A" };

function dueTomorrow(title = "Cordless drill"): NotificationView {
  return {
    id: "notification-due",
    kind: "loan_due_tomorrow",
    createdAt: new Date(),
    read: false,
    community: COMMUNITY,
    listing: { id: "clx0item00000001", title },
    loan: { id: "clx0loan000000001", endDate: new Date("2030-06-12T00:00:00.000Z") },
  };
}

function render() {
  return NotificationsContent().then(renderToStaticMarkup);
}

function text(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

beforeEach(() => {
  requireUserMock.mockReset();
  listNotificationsMock.mockReset();
  requireUserMock.mockResolvedValue({ id: "session-user-id", name: "Bob", image: null });
});

describe("NotificationsContent: due-tomorrow reminder", () => {
  it("says which loan is due back tomorrow, with the item, community and date, linking to My loans", async () => {
    listNotificationsMock.mockResolvedValue([dueTomorrow()]);

    const [item = ""] = listItems(await render());

    expect(text(item)).toContain("Your loan of Cordless drill in Dorm A is due back tomorrow, Jun 12, 2030.");
    expect(item).toContain(`href="/c/${COMMUNITY.id}/loans"`);
  });

  it("renders the title as plain text, never HTML", async () => {
    listNotificationsMock.mockResolvedValue([dueTomorrow("<script>alert(1)</script>")]);

    const html = await render();

    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });
});
