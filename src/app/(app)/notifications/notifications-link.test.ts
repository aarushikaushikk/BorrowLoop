import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// connection() only works inside a real Next.js request; it is a no-op here.
const { connectionMock } = vi.hoisted(() => ({ connectionMock: vi.fn(async () => {}) }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: connectionMock,
}));

const { getCurrentUserMock, countUnreadMock } = vi.hoisted(() => ({
  getCurrentUserMock: vi.fn<() => Promise<{ id: string; name: string | null; image: string | null } | null>>(),
  countUnreadMock: vi.fn<(user: { id: string }) => Promise<number>>(),
}));

vi.mock("@/server/auth/session", () => ({ getCurrentUser: getCurrentUserMock }));
vi.mock("@/server/dal/notifications", () => ({ countUnreadNotifications: countUnreadMock }));

import { NotificationsLink } from "@/app/(app)/notifications/notifications-link";

// #57: the "Notifications (n)" link in the nav. It only hides when signed
// out; the pages it sits on do their own access checks.

const SESSION_USER = { id: "session-user-id", name: "Lee", image: null };

async function render(): Promise<string> {
  const element = await NotificationsLink();
  return element ? renderToStaticMarkup(element) : "";
}

/** Markup with tags removed and whitespace collapsed. */
function text(html: string): string {
  return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

beforeEach(() => {
  connectionMock.mockClear();
  getCurrentUserMock.mockReset();
  countUnreadMock.mockReset();
  getCurrentUserMock.mockResolvedValue(SESSION_USER);
  countUnreadMock.mockResolvedValue(0);
});

describe("NotificationsLink", () => {
  it("waits for the request before reading the session", async () => {
    const order: string[] = [];
    connectionMock.mockImplementationOnce(async () => {
      order.push("connection");
    });
    getCurrentUserMock.mockImplementationOnce(async () => {
      order.push("getCurrentUser");
      return SESSION_USER;
    });

    await render();

    expect(order).toStrictEqual(["connection", "getCurrentUser"]);
  });

  it("renders nothing, and counts nothing, when signed out", async () => {
    getCurrentUserMock.mockResolvedValue(null);

    await expect(render()).resolves.toBe("");
    expect(countUnreadMock).not.toHaveBeenCalled();
  });

  it("counts unread notifications for the session user's id only", async () => {
    await render();

    expect(countUnreadMock).toHaveBeenCalledTimes(1);
    expect(countUnreadMock).toHaveBeenCalledWith({ id: SESSION_USER.id });
  });

  it("links to /notifications with no count when nothing is unread", async () => {
    const html = await render();

    expect(html).toContain('href="/notifications"');
    expect(text(html)).toBe("Notifications");
  });

  it("shows the unread count, with an accessible label", async () => {
    countUnreadMock.mockResolvedValue(3);

    const html = await render();

    expect(html).toContain('href="/notifications"');
    expect(text(html)).toBe("Notifications (3)");
    expect(html).toContain('aria-label="Notifications, 3 unread"');
  });

  it("caps the visible count at 99+", async () => {
    countUnreadMock.mockResolvedValue(120);

    const html = await render();

    expect(text(html)).toBe("Notifications (99+)");
    expect(html).toContain('aria-label="Notifications, 120 unread"');
  });
});
