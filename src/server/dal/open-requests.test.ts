import { beforeEach, describe, expect, it, vi } from "vitest";
import { NotificationType } from "@/generated/prisma/enums";

vi.mock("server-only", () => ({}));

import type { Notifier } from "@/server/notifications/notifier";
import {
  OPEN_REQUESTS_LIMIT,
  closeOpenRequest,
  createOpenRequest,
  listOpenRequests,
  type OpenRequestDb,
} from "./open-requests";

// US-4 AC3 (#10): open requests against a fake client. The real transaction,
// rollback and relation filters are checked against Postgres in
// prisma/open-requests.test.ts.

const tx = vi.hoisted(() => ({
  membership: { findUnique: vi.fn(), findMany: vi.fn() },
  openRequest: { create: vi.fn(), findMany: vi.fn(), updateMany: vi.fn() },
}));

const $transaction = vi.fn(async (callback: (client: typeof tx) => unknown) => callback(tx));
const fakeDb = { $transaction, openRequest: tx.openRequest } as unknown as OpenRequestDb;
const getClient = () => fakeDb;

const notifier = { notify: vi.fn(), notifyMany: vi.fn() } satisfies Notifier;

const USER = { id: "requester-1" };
const COMMUNITY_ID = "community-1";
const POSTED = new Date("2026-12-14T15:30:00.000Z");
const SATURDAY = new Date("2026-12-19T00:00:00.000Z");
const SUNDAY = new Date("2026-12-20T00:00:00.000Z");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(POSTED);
  for (const fn of [...Object.values(tx.membership), ...Object.values(tx.openRequest)]) fn.mockReset();
  $transaction.mockClear();
  notifier.notify.mockReset();
  notifier.notifyMany.mockReset();
  tx.membership.findUnique.mockResolvedValue({ id: "membership-1" });
  tx.membership.findMany.mockResolvedValue([{ userId: "member-2" }, { userId: "member-3" }]);
  tx.openRequest.create.mockResolvedValue({ id: "open-request-1" });
  tx.openRequest.findMany.mockResolvedValue([]);
  tx.openRequest.updateMany.mockResolvedValue({ count: 1 });
});

describe("createOpenRequest", () => {
  const INPUT = { communityId: COMMUNITY_ID, description: "A tent for two", range: null };

  it("checks the session user's membership inside the transaction", async () => {
    await createOpenRequest(USER, INPUT, getClient, notifier);

    expect($transaction).toHaveBeenCalledTimes(1);
    expect(tx.membership.findUnique).toHaveBeenCalledWith({
      where: { userId_communityId: { userId: "requester-1", communityId: COMMUNITY_ID } },
      select: { id: true },
    });
  });

  it("returns not_found and writes nothing for a non-member", async () => {
    tx.membership.findUnique.mockResolvedValue(null);

    await expect(createOpenRequest(USER, INPUT, getClient, notifier)).resolves.toBe("not_found");
    expect(tx.openRequest.create).not.toHaveBeenCalled();
    expect(notifier.notifyMany).not.toHaveBeenCalled();
  });

  it("stores the requester from the session and an expiry 14 days out when there are no dates", async () => {
    await expect(createOpenRequest(USER, INPUT, getClient, notifier)).resolves.toStrictEqual({ id: "open-request-1" });

    expect(tx.openRequest.create).toHaveBeenCalledWith({
      data: {
        communityId: COMMUNITY_ID,
        requesterId: "requester-1",
        description: "A tent for two",
        startDate: null,
        endDate: null,
        expiresAt: new Date("2026-12-28T15:30:00.000Z"),
      },
      select: { id: true },
    });
  });

  it("stores the dates and expires the day after the end date", async () => {
    await createOpenRequest(USER, { ...INPUT, range: { startDate: SATURDAY, endDate: SUNDAY } }, getClient, notifier);

    expect(tx.openRequest.create.mock.calls[0]?.[0]?.data).toMatchObject({
      startDate: SATURDAY,
      endDate: SUNDAY,
      expiresAt: new Date("2026-12-21T00:00:00.000Z"),
    });
  });

  it("notifies every other member of the community, read from the database", async () => {
    await createOpenRequest(USER, INPUT, getClient, notifier);

    expect(tx.membership.findMany).toHaveBeenCalledWith({
      where: { communityId: COMMUNITY_ID, userId: { not: "requester-1" } },
      select: { userId: true },
    });
    expect(notifier.notifyMany).toHaveBeenCalledWith(tx, [
      {
        type: NotificationType.OPEN_REQUEST_POSTED,
        userId: "member-2",
        communityId: COMMUNITY_ID,
        openRequestId: "open-request-1",
      },
      {
        type: NotificationType.OPEN_REQUEST_POSTED,
        userId: "member-3",
        communityId: COMMUNITY_ID,
        openRequestId: "open-request-1",
      },
    ]);
  });

  it("doesn't call the notifier when the requester is the only member", async () => {
    tx.membership.findMany.mockResolvedValue([]);

    await expect(createOpenRequest(USER, INPUT, getClient, notifier)).resolves.toStrictEqual({ id: "open-request-1" });
    expect(notifier.notifyMany).not.toHaveBeenCalled();
  });

  it("lets a notifier failure propagate, so the transaction rolls back", async () => {
    const failure = new Error("notifier failed");
    notifier.notifyMany.mockRejectedValue(failure);

    await expect(createOpenRequest(USER, INPUT, getClient, notifier)).rejects.toBe(failure);
  });

  it("throws a RangeError for a range that ends before it starts, before any query", async () => {
    await expect(
      createOpenRequest(USER, { ...INPUT, range: { startDate: SUNDAY, endDate: SATURDAY } }, getClient, notifier),
    ).rejects.toThrow(RangeError);
    expect($transaction).not.toHaveBeenCalled();
  });
});

describe("listOpenRequests", () => {
  it("reads OPEN, unexpired requests in a community the user belongs to, newest first", async () => {
    await listOpenRequests(USER, COMMUNITY_ID, POSTED, getClient);

    const query = tx.openRequest.findMany.mock.calls[0]?.[0];
    expect(query?.where).toStrictEqual({
      communityId: COMMUNITY_ID,
      community: { memberships: { some: { userId: "requester-1" } } },
      status: "OPEN",
      expiresAt: { gt: POSTED },
    });
    expect(query?.orderBy).toStrictEqual([{ createdAt: "desc" }, { id: "desc" }]);
    expect(OPEN_REQUESTS_LIMIT).toBe(50);
    expect(query?.take).toBe(50);
  });

  it("selects the requester's name but never an email", async () => {
    await listOpenRequests(USER, COMMUNITY_ID, POSTED, getClient);

    const select = tx.openRequest.findMany.mock.calls[0]?.[0]?.select;
    expect(select?.requester).toStrictEqual({ select: { id: true, name: true } });
    expect(JSON.stringify(select)).not.toContain("email");
  });

  it("maps rows to views and marks the session user's own", async () => {
    tx.openRequest.findMany.mockResolvedValue([
      {
        id: "open-request-2",
        description: "A ladder",
        startDate: SATURDAY,
        endDate: SUNDAY,
        createdAt: POSTED,
        requester: { id: "member-2", name: "Lee" },
      },
      {
        id: "open-request-1",
        description: "A tent",
        startDate: null,
        endDate: null,
        createdAt: POSTED,
        requester: { id: "requester-1", name: null },
      },
    ]);

    await expect(listOpenRequests(USER, COMMUNITY_ID, POSTED, getClient)).resolves.toStrictEqual([
      {
        id: "open-request-2",
        description: "A ladder",
        startDate: SATURDAY,
        endDate: SUNDAY,
        requesterName: "Lee",
        mine: false,
        createdAt: POSTED,
      },
      {
        id: "open-request-1",
        description: "A tent",
        startDate: null,
        endDate: null,
        requesterName: null,
        mine: true,
        createdAt: POSTED,
      },
    ]);
  });
});

describe("closeOpenRequest", () => {
  const INPUT = { communityId: COMMUNITY_ID, openRequestId: "open-request-1" };

  it("closes with one update scoped to the requester, OPEN status and their membership", async () => {
    await expect(closeOpenRequest(USER, INPUT, getClient)).resolves.toBe("closed");

    expect(tx.openRequest.updateMany).toHaveBeenCalledWith({
      where: {
        id: "open-request-1",
        communityId: COMMUNITY_ID,
        requesterId: "requester-1",
        status: "OPEN",
        community: { memberships: { some: { userId: "requester-1" } } },
      },
      data: { status: "CLOSED" },
    });
  });

  it("returns not_found when nothing matched", async () => {
    tx.openRequest.updateMany.mockResolvedValue({ count: 0 });

    await expect(closeOpenRequest(USER, INPUT, getClient)).resolves.toBe("not_found");
  });
});
