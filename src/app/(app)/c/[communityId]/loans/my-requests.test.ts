import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { listItems } from "@/test/markup";
import type { CommunityAccessResult } from "@/server/auth/guards";
import type { MyPendingRequest } from "@/server/dal/loans";

// connection() only works inside a real Next.js request; it is a no-op here.
const { connectionMock } = vi.hoisted(() => ({ connectionMock: vi.fn(async () => {}) }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: connectionMock,
}));

const { getCommunityAccessMock, listMyPendingRequestsMock, notFoundMock } = vi.hoisted(() => ({
  getCommunityAccessMock: vi.fn<
    (input: { params: unknown; level: "member" | "admin"; callbackPath: string }) => Promise<{
      user: { id: string; name: string | null; image: string | null };
      access: CommunityAccessResult;
    }>
  >(),
  listMyPendingRequestsMock: vi.fn<(user: { id: string }, communityId: string) => Promise<MyPendingRequest[]>>(),
  notFoundMock: vi.fn((): never => {
    throw new Error("NEXT_HTTP_ERROR_FALLBACK;404");
  }),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth/community-access", () => ({ getCommunityAccess: getCommunityAccessMock }));
vi.mock("@/server/dal/loans", () => ({ listMyPendingRequests: listMyPendingRequestsMock }));
const { getUnreadCountsMock } = vi.hoisted(() => ({
  getUnreadCountsMock: vi.fn<(user: { id: string }, communityId: string, requestIds: string[]) => Promise<Map<string, number>>>(),
}));
vi.mock("@/server/dal/messages", () => ({ getUnreadCounts: getUnreadCountsMock }));
vi.mock("next/navigation", () => ({ notFound: notFoundMock }));
vi.mock("@/app/(app)/c/[communityId]/loans/cancel-request-button", () => ({
  CancelRequestButton: ({ requestId }: { requestId: string }) =>
    createElement("span", { "data-cancel-request": requestId }),
}));

import { MyRequestsContent } from "@/app/(app)/c/[communityId]/loans/my-requests-content";

// US-6 (#12) AC1: the borrower sees their pending requests on "My loans" and
// can cancel each one (Requested → Cancelled).

const COMMUNITY_ID = "clx0community0001";
const AUTHORIZED_COMMUNITY_ID = "clx0authorized001";
const SESSION_USER = { id: "session-user-id", name: "Bob", image: null };
const ALLOW = { decision: "allow", communityId: AUTHORIZED_COMMUNITY_ID } as const;

function pending(overrides: Partial<MyPendingRequest> = {}): MyPendingRequest {
  return {
    id: "clx0request000001",
    item: { id: "clx0item00000001", title: "Cordless drill" },
    startDate: new Date("2030-06-10T00:00:00.000Z"),
    endDate: new Date("2030-06-12T00:00:00.000Z"),
    ...overrides,
  };
}

function render() {
  return MyRequestsContent({ params: Promise.resolve({ communityId: COMMUNITY_ID }) }).then(renderToStaticMarkup);
}

function text(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

beforeEach(() => {
  getUnreadCountsMock.mockResolvedValue(new Map());
  getCommunityAccessMock.mockReset();
  listMyPendingRequestsMock.mockReset();
  notFoundMock.mockClear();
  getCommunityAccessMock.mockResolvedValue({ user: SESSION_USER, access: ALLOW });
  listMyPendingRequestsMock.mockResolvedValue([]);
});

describe("MyRequestsContent", () => {
  it("checks membership with the route params, returning to the loans page after sign-in", async () => {
    await render();

    expect(getCommunityAccessMock).toHaveBeenCalledWith({
      params: { communityId: COMMUNITY_ID },
      level: "member",
      callbackPath: `/c/${COMMUNITY_ID}/loans`,
    });
  });

  it.each<CommunityAccessResult>([{ decision: "not_found" }, { decision: "forbidden" }])(
    "renders not-found and reads nothing when access is %o",
    async (access) => {
      getCommunityAccessMock.mockResolvedValue({ user: SESSION_USER, access });

      await expect(render()).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
      expect(listMyPendingRequestsMock).not.toHaveBeenCalled();
    },
  );

  it("reads pending requests for the session user in the authorized community only", async () => {
    await render();

    expect(listMyPendingRequestsMock).toHaveBeenCalledWith({ id: SESSION_USER.id }, AUTHORIZED_COMMUNITY_ID);
  });

  it("renders nothing when there are no pending requests", async () => {
    expect(await render()).toBe("");
  });

  it("lists each pending request with its item and dates, and a cancel control for it", async () => {
    listMyPendingRequestsMock.mockResolvedValue([
      pending(),
      pending({ id: "request-2", item: { id: "item-2", title: "Ladder" } }),
    ]);

    const html = await render();
    const [first = "", second = ""] = listItems(html);

    expect(text(html)).toContain("Pending requests");
    expect(text(first)).toContain("Cordless drill");
    expect(text(first)).toContain("Jun 10 – Jun 12, 2030");
    expect(text(first)).toContain("Requested");
    expect(first).toContain('data-cancel-request="clx0request000001"');
    expect(text(second)).toContain("Ladder");
    expect(second).toContain('data-cancel-request="request-2"');
  });

  it("renders titles as plain text, never HTML", async () => {
    listMyPendingRequestsMock.mockResolvedValue([pending({ item: { id: "item-1", title: "<script>x</script>" } })]);

    const html = await render();

    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });
});

describe("MyRequestsContent chat entry (US-9 AC1, AC6)", () => {
  it("links a pending request to its chat thread and shows its unread count", async () => {
    listMyPendingRequestsMock.mockResolvedValue([pending()]);
    getUnreadCountsMock.mockResolvedValue(new Map([["clx0request000001", 2]]));

    const html = await render();

    expect(html).toContain(`href="/c/${AUTHORIZED_COMMUNITY_ID}/requests/clx0request000001/chat"`);
    expect(html).toContain("2 unread");
    expect(getUnreadCountsMock).toHaveBeenCalledWith({ id: SESSION_USER.id }, AUTHORIZED_COMMUNITY_ID, ["clx0request000001"]);
  });
});
