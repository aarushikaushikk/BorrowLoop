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
  requireUserMock:
    vi.fn<(callbackPath?: unknown) => Promise<{ id: string; name: string | null; image: string | null }>>(),
  listNotificationsMock: vi.fn<(user: { id: string }) => Promise<NotificationView[]>>(),
}));

vi.mock("@/server/auth/session", () => ({ requireUser: requireUserMock }));
vi.mock("@/server/dal/notifications", () => ({ listNotifications: listNotificationsMock }));
vi.mock("@/app/(app)/notifications/mark-notifications-read", () => ({
  MarkNotificationsRead: ({ upTo }: { upTo: string }) => createElement("span", { "data-mark-read-up-to": upTo }),
}));

import { NotificationsContent } from "@/app/(app)/notifications/notifications-content";

// US-4 AC3 (#10): members see "<name> is looking for: <description>" on
// /notifications, linking to their community's search page.

const COMMUNITY = { id: "clx0community0001", name: "Dorm A" };

function openRequestNotice(
  overrides: Partial<Extract<NotificationView, { kind: "open_request_posted" }>["openRequest"]> = {},
): NotificationView {
  return {
    id: "notification-open-request",
    kind: "open_request_posted",
    createdAt: new Date(),
    read: false,
    community: COMMUNITY,
    openRequest: {
      id: "clx0openrequest01",
      description: "A tent for two",
      requesterName: "Lee",
      startDate: null,
      endDate: null,
      ...overrides,
    },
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

describe("NotificationsContent: open requests", () => {
  it("says who is looking for what, and where, linking to the community's search page", async () => {
    listNotificationsMock.mockResolvedValue([openRequestNotice()]);

    const [item = ""] = listItems(await render());

    expect(text(item)).toContain("Lee is looking for: A tent for two");
    expect(text(item)).toContain("Dorm A");
    expect(item).toContain(`href="/c/${COMMUNITY.id}/search"`);
  });

  it("shows the requested dates when there are some", async () => {
    listNotificationsMock.mockResolvedValue([
      openRequestNotice({
        startDate: new Date("2026-12-19T00:00:00.000Z"),
        endDate: new Date("2026-12-20T00:00:00.000Z"),
      }),
    ]);

    const [item = ""] = listItems(await render());

    expect(text(item)).toContain("Dec 19 – Dec 20, 2026");
  });

  it("says 'A member' when the requester has no name", async () => {
    listNotificationsMock.mockResolvedValue([openRequestNotice({ requesterName: null })]);

    const [item = ""] = listItems(await render());

    expect(text(item)).toContain("A member is looking for: A tent for two");
  });

  it("renders the description as plain text, never HTML", async () => {
    listNotificationsMock.mockResolvedValue([openRequestNotice({ description: "<script>alert(1)</script>" })]);

    const html = await render();

    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });
});
