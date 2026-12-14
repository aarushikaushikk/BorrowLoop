import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { ItemStatus, NotificationType } from "@/generated/prisma/enums";

vi.mock("server-only", () => ({}));

import {
  NOTIFICATIONS_LIMIT,
  countUnreadNotifications,
  listNotifications,
  markNotificationsRead,
} from "./notifications";

// #57: reading a user's in-app notifications, against a fake client. The real
// queries and relation filters are checked against Postgres in
// prisma/notifications.test.ts.

const { findMany, count, updateMany } = vi.hoisted(() => ({
  findMany: vi.fn(),
  count: vi.fn(),
  updateMany: vi.fn(),
}));

// Stand-in for the one delegate the module uses (same cast pattern as the other DAL tests).
const fakeDb = { notification: { findMany, count, updateMany } } as unknown as Pick<PrismaClient, "notification">;
const getClient = () => fakeDb;

const USER = { id: "user-1" };
const NOW = new Date("2026-12-08T12:00:00Z");
const CREATED = new Date("2026-12-08T09:00:00Z");
const COMMUNITY = { id: "community-1", name: "Dorm A" };

/** Only the session user's notifications, in communities they still belong to. */
const USER_SCOPE = {
  userId: USER.id,
  community: { memberships: { some: { userId: USER.id } } },
};

/** A row as the list query selects it. */
function row(overrides: Record<string, unknown> = {}) {
  return {
    id: "notification-1",
    type: NotificationType.LISTING_APPROVED,
    createdAt: CREATED,
    readAt: null,
    community: COMMUNITY,
    item: {
      id: "item-1",
      title: "Cordless drill",
      status: ItemStatus.PUBLISHED,
      reviewReason: null,
      reviewNote: null,
      owner: { name: "Sam" },
    },
    ...overrides,
  };
}

/** The item part of a row, with overrides. */
function item(overrides: Record<string, unknown> = {}) {
  return { ...row().item, ...overrides };
}

beforeEach(() => {
  findMany.mockReset();
  count.mockReset();
  updateMany.mockReset();
  findMany.mockResolvedValue([]);
  count.mockResolvedValue(0);
  updateMany.mockResolvedValue({ count: 0 });
});

describe("listNotifications query", () => {
  it("scopes to the session user and the communities they still belong to", async () => {
    await listNotifications(USER, getClient);

    expect(findMany).toHaveBeenCalledTimes(1);
    expect(findMany.mock.calls[0]?.[0]?.where).toStrictEqual(USER_SCOPE);
  });

  it("orders newest first, then by id so the order is stable", async () => {
    await listNotifications(USER, getClient);

    expect(findMany.mock.calls[0]?.[0]?.orderBy).toStrictEqual([{ createdAt: "desc" }, { id: "desc" }]);
  });

  it("takes at most NOTIFICATIONS_LIMIT by default, or the given limit", async () => {
    await listNotifications(USER, getClient);
    await listNotifications(USER, getClient, 5);

    expect(NOTIFICATIONS_LIMIT).toBe(50);
    expect(findMany.mock.calls[0]?.[0]?.take).toBe(50);
    expect(findMany.mock.calls[1]?.[0]?.take).toBe(5);
  });

  it("selects the community's id and name, and only the listing fields it shows", async () => {
    await listNotifications(USER, getClient);

    const select = findMany.mock.calls[0]?.[0]?.select;
    expect(select?.community).toStrictEqual({ select: { id: true, name: true } });
    expect(select?.item).toStrictEqual({
      select: {
        id: true,
        title: true,
        status: true,
        reviewReason: true,
        reviewNote: true,
        owner: { select: { name: true } },
      },
    });
  });

  it("never selects an email", async () => {
    await listNotifications(USER, getClient);

    expect(findMany).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(findMany.mock.calls[0]?.[0])).not.toContain("email");
  });
});

describe("listNotifications results", () => {
  it("maps an approval to listing_approved with the listing's id and title only", async () => {
    findMany.mockResolvedValue([row()]);

    await expect(listNotifications(USER, getClient)).resolves.toStrictEqual([
      {
        id: "notification-1",
        kind: "listing_approved",
        createdAt: CREATED,
        read: false,
        community: COMMUNITY,
        listing: { id: "item-1", title: "Cordless drill" },
      },
    ]);
  });

  it("maps a rejection to listing_rejected with the stored reason and note", async () => {
    findMany.mockResolvedValue([
      row({
        type: NotificationType.LISTING_REJECTED,
        item: item({ status: ItemStatus.ARCHIVED, reviewReason: "PHOTO_UNCLEAR", reviewNote: "Too dark to see." }),
      }),
    ]);

    await expect(listNotifications(USER, getClient)).resolves.toStrictEqual([
      {
        id: "notification-1",
        kind: "listing_rejected",
        createdAt: CREATED,
        read: false,
        community: COMMUNITY,
        listing: { id: "item-1", title: "Cordless drill", reason: "PHOTO_UNCLEAR", note: "Too dark to see." },
      },
    ]);
  });

  it("gives a null reason for a stored code that isn't on the fixed list", async () => {
    findMany.mockResolvedValue([
      row({
        type: NotificationType.LISTING_REJECTED,
        item: item({ status: ItemStatus.ARCHIVED, reviewReason: "LEGACY" }),
      }),
    ]);

    const [notice] = await listNotifications(USER, getClient);

    expect(notice?.kind).toBe("listing_rejected");
    expect(notice?.kind === "listing_rejected" ? notice.listing.reason : "wrong kind").toBeNull();
  });

  it("maps a submission to listing_submitted with the lender's name, awaiting review while still pending", async () => {
    findMany.mockResolvedValue([
      row({ type: NotificationType.LISTING_SUBMITTED, item: item({ status: ItemStatus.PENDING_REVIEW }) }),
    ]);

    await expect(listNotifications(USER, getClient)).resolves.toStrictEqual([
      {
        id: "notification-1",
        kind: "listing_submitted",
        createdAt: CREATED,
        read: false,
        community: COMMUNITY,
        listing: { id: "item-1", title: "Cordless drill", lenderName: "Sam", awaitingReview: true },
      },
    ]);
  });

  it.each([[ItemStatus.PUBLISHED], [ItemStatus.ARCHIVED]])(
    "marks a submission as no longer awaiting review once the listing is %s",
    async (status) => {
      findMany.mockResolvedValue([row({ type: NotificationType.LISTING_SUBMITTED, item: item({ status }) })]);

      const [notice] = await listNotifications(USER, getClient);

      expect(notice?.kind).toBe("listing_submitted");
      expect(notice?.kind === "listing_submitted" ? notice.listing.awaitingReview : "wrong kind").toBe(false);
    },
  );

  it("passes a missing lender name through as null", async () => {
    findMany.mockResolvedValue([
      row({
        type: NotificationType.LISTING_SUBMITTED,
        item: item({ status: ItemStatus.PENDING_REVIEW, owner: { name: null } }),
      }),
    ]);

    const [notice] = await listNotifications(USER, getClient);

    expect(notice?.kind === "listing_submitted" ? notice.listing.lenderName : "wrong kind").toBeNull();
  });

  it("marks a notification read when it has a readAt", async () => {
    findMany.mockResolvedValue([row({ readAt: NOW })]);

    const [notice] = await listNotifications(USER, getClient);

    expect(notice?.read).toBe(true);
  });

  it("keeps the query's order and skips a notification whose listing is gone", async () => {
    findMany.mockResolvedValue([
      row({ id: "notification-3" }),
      row({ id: "notification-2", item: null }),
      row({ id: "notification-1" }),
    ]);

    const notices = await listNotifications(USER, getClient);

    expect(notices.map((n) => n.id)).toStrictEqual(["notification-3", "notification-1"]);
  });
});

describe("countUnreadNotifications", () => {
  it("counts only the session user's unread notifications in communities they still belong to", async () => {
    count.mockResolvedValue(3);

    await expect(countUnreadNotifications(USER, getClient)).resolves.toBe(3);
    expect(count).toHaveBeenCalledTimes(1);
    expect(count.mock.calls[0]?.[0]).toStrictEqual({ where: { ...USER_SCOPE, readAt: null } });
  });
});

describe("markNotificationsRead", () => {
  const UP_TO = new Date("2026-12-08T11:59:00Z");

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("marks only the session user's unread notifications created up to the given time", async () => {
    await markNotificationsRead(USER, UP_TO, getClient);

    expect(updateMany).toHaveBeenCalledTimes(1);
    expect(updateMany.mock.calls[0]?.[0]?.where).toStrictEqual({
      userId: USER.id,
      readAt: null,
      createdAt: { lte: UP_TO },
    });
  });

  it("stamps readAt with the current time and writes nothing else", async () => {
    await markNotificationsRead(USER, UP_TO, getClient);

    expect(updateMany.mock.calls[0]?.[0]?.data).toStrictEqual({ readAt: NOW });
  });

  it("returns how many notifications it marked", async () => {
    updateMany.mockResolvedValue({ count: 2 });

    await expect(markNotificationsRead(USER, UP_TO, getClient)).resolves.toBe(2);
  });
});

// US-5 AC3 (#11): a borrower is told when the lender declines their request.
describe("listNotifications: declined loan requests", () => {
  const START = new Date("2030-06-10T00:00:00Z");
  const END = new Date("2030-06-12T00:00:00Z");

  /** A LOAN_REQUEST_DECLINED row as the list query selects it. */
  function declinedRow(overrides: Record<string, unknown> = {}) {
    return row({
      type: "LOAN_REQUEST_DECLINED",
      borrowRequest: { id: "request-1", startDate: START, endDate: END },
      ...overrides,
    });
  }

  it("selects the declined request's id and dates, and nothing else from it", async () => {
    await listNotifications(USER, getClient);

    const select = findMany.mock.calls[0]?.[0]?.select;
    expect(select?.borrowRequest).toStrictEqual({ select: { id: true, startDate: true, endDate: true } });
  });

  it("maps a decline to loan_request_declined with the listing's id and title and the requested dates", async () => {
    findMany.mockResolvedValue([declinedRow()]);

    await expect(listNotifications(USER, getClient)).resolves.toStrictEqual([
      {
        id: "notification-1",
        kind: "loan_request_declined",
        createdAt: CREATED,
        read: false,
        community: COMMUNITY,
        listing: { id: "item-1", title: "Cordless drill" },
        request: { id: "request-1", startDate: START, endDate: END },
      },
    ]);
  });

  it("skips a decline whose request is gone", async () => {
    findMany.mockResolvedValue([declinedRow({ borrowRequest: null }), row({ id: "notification-2" })]);

    const notices = await listNotifications(USER, getClient);

    expect(notices.map((n) => n.id)).toStrictEqual(["notification-2"]);
  });
});

// US-4 AC3 (#10): members are told when someone in their community posts an
// open request. The notice has no item.
describe("listNotifications: open requests", () => {
  const START = new Date("2026-12-19T00:00:00Z");
  const END = new Date("2026-12-20T00:00:00Z");

  /** An OPEN_REQUEST_POSTED row as the list query selects it. */
  function openRequestRow(overrides: Record<string, unknown> = {}) {
    return row({
      type: "OPEN_REQUEST_POSTED",
      item: null,
      openRequest: {
        id: "open-request-1",
        description: "A tent for two",
        startDate: START,
        endDate: END,
        requester: { name: "Lee" },
      },
      ...overrides,
    });
  }

  it("selects the open request's description, dates and requester name, and no email", async () => {
    await listNotifications(USER, getClient);

    const select = findMany.mock.calls[0]?.[0]?.select;
    expect(select?.openRequest).toStrictEqual({
      select: { id: true, description: true, startDate: true, endDate: true, requester: { select: { name: true } } },
    });
    expect(JSON.stringify(findMany.mock.calls[0]?.[0])).not.toContain("email");
  });

  it("maps a notice without an item to open_request_posted", async () => {
    findMany.mockResolvedValue([openRequestRow()]);

    await expect(listNotifications(USER, getClient)).resolves.toStrictEqual([
      {
        id: "notification-1",
        kind: "open_request_posted",
        createdAt: CREATED,
        read: false,
        community: COMMUNITY,
        openRequest: {
          id: "open-request-1",
          description: "A tent for two",
          requesterName: "Lee",
          startDate: START,
          endDate: END,
        },
      },
    ]);
  });

  it("skips a notice whose open request is gone", async () => {
    findMany.mockResolvedValue([openRequestRow({ openRequest: null }), row({ id: "notification-2" })]);

    const notices = await listNotifications(USER, getClient);

    expect(notices.map((n) => n.id)).toStrictEqual(["notification-2"]);
  });

  it("still skips a listing notice whose item is gone", async () => {
    findMany.mockResolvedValue([row({ item: null }), openRequestRow({ id: "notification-2" })]);

    const notices = await listNotifications(USER, getClient);

    expect(notices.map((n) => n.id)).toStrictEqual(["notification-2"]);
  });
});
