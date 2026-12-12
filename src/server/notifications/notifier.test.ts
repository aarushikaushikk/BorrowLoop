import { beforeEach, describe, expect, it, vi } from "vitest";
import { NotificationType } from "@/generated/prisma/enums";

vi.mock("server-only", () => ({}));

import { prismaNotifier, type NotificationInput, type NotificationTx } from "./notifier";

// #57: the default notifier writes one Notification row per recipient through
// the transaction client it's given. Real inserts are checked against Postgres
// in prisma/notifications.test.ts.

const { create, createMany } = vi.hoisted(() => ({
  create: vi.fn(),
  createMany: vi.fn(),
}));

// Stand-in for the one delegate the notifier uses (same cast pattern as the DAL tests).
const fakeTx = { notification: { create, createMany } } as unknown as NotificationTx;

const ADMIN_NOTICE: NotificationInput = {
  type: NotificationType.LISTING_SUBMITTED,
  userId: "admin-1",
  communityId: "community-1",
  itemId: "item-1",
};

beforeEach(() => {
  create.mockReset();
  createMany.mockReset();
  create.mockResolvedValue({ id: "notification-1" });
  createMany.mockResolvedValue({ count: 0 });
});

describe("prismaNotifier.notify", () => {
  it("writes one notification with the recipient, community, type and item", async () => {
    await prismaNotifier.notify(fakeTx, ADMIN_NOTICE);

    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]?.[0]).toStrictEqual({
      data: {
        userId: "admin-1",
        communityId: "community-1",
        type: NotificationType.LISTING_SUBMITTED,
        itemId: "item-1",
      },
    });
  });

  it("writes only the four known fields, ignoring anything else passed in", async () => {
    // Fields a caller must never be able to set, such as a pre-read time.
    const tampered = { ...ADMIN_NOTICE, readAt: new Date(), email: "someone@example.com" };

    await prismaNotifier.notify(fakeTx, tampered);

    expect(Object.keys(create.mock.calls[0]?.[0]?.data ?? {}).sort()).toStrictEqual([
      "communityId",
      "itemId",
      "type",
      "userId",
    ]);
  });
});

describe("prismaNotifier.notifyMany", () => {
  it("writes one row per recipient in a single createMany", async () => {
    const second = { ...ADMIN_NOTICE, userId: "admin-2" };

    await prismaNotifier.notifyMany(fakeTx, [ADMIN_NOTICE, second]);

    expect(createMany).toHaveBeenCalledTimes(1);
    expect(createMany.mock.calls[0]?.[0]).toStrictEqual({
      data: [
        { userId: "admin-1", communityId: "community-1", type: NotificationType.LISTING_SUBMITTED, itemId: "item-1" },
        { userId: "admin-2", communityId: "community-1", type: NotificationType.LISTING_SUBMITTED, itemId: "item-1" },
      ],
    });
  });

  it("writes only the four known fields for each recipient", async () => {
    const tampered = { ...ADMIN_NOTICE, readAt: new Date() };

    await prismaNotifier.notifyMany(fakeTx, [tampered]);

    expect(createMany.mock.calls[0]?.[0]?.data).toStrictEqual([
      { userId: "admin-1", communityId: "community-1", type: NotificationType.LISTING_SUBMITTED, itemId: "item-1" },
    ]);
  });

  it("writes nothing when there are no recipients", async () => {
    await prismaNotifier.notifyMany(fakeTx, []);

    expect(createMany).not.toHaveBeenCalled();
  });
});

// US-4 AC3 (#10): an open request notice points at the open request, not an item.
describe("prismaNotifier: open request notices", () => {
  const OPEN_REQUEST_NOTICE: NotificationInput = {
    type: NotificationType.OPEN_REQUEST_POSTED,
    userId: "member-1",
    communityId: "community-1",
    openRequestId: "open-request-1",
  };

  it("writes the recipient, community, type and open request, and no item", async () => {
    await prismaNotifier.notify(fakeTx, OPEN_REQUEST_NOTICE);

    expect(create.mock.calls[0]?.[0]).toStrictEqual({
      data: {
        userId: "member-1",
        communityId: "community-1",
        type: NotificationType.OPEN_REQUEST_POSTED,
        openRequestId: "open-request-1",
      },
    });
  });

  it("writes one row per recipient in notifyMany", async () => {
    await prismaNotifier.notifyMany(fakeTx, [OPEN_REQUEST_NOTICE, { ...OPEN_REQUEST_NOTICE, userId: "member-2" }]);

    expect(createMany.mock.calls[0]?.[0]?.data).toStrictEqual([
      { userId: "member-1", communityId: "community-1", type: "OPEN_REQUEST_POSTED", openRequestId: "open-request-1" },
      { userId: "member-2", communityId: "community-1", type: "OPEN_REQUEST_POSTED", openRequestId: "open-request-1" },
    ]);
  });

  it("ignores an item ID smuggled into an open request notice", async () => {
    await prismaNotifier.notify(fakeTx, { ...OPEN_REQUEST_NOTICE, itemId: "item-1" } as NotificationInput);

    expect(create.mock.calls[0]?.[0]?.data).not.toHaveProperty("itemId");
  });
});
