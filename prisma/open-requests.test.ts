import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createPrismaClient } from "../src/lib/prisma";

vi.mock("server-only", () => ({}));

import { closeOpenRequest, createOpenRequest, listOpenRequests } from "@/server/dal/open-requests";
import { listNotifications } from "@/server/dal/notifications";
import { prismaNotifier, type Notifier } from "@/server/notifications/notifier";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

// US-4 AC3 (#10) against a real Postgres: posting an open request notifies
// every other member of that community, and only them, in the same
// transaction. Runs only when TEST_DATABASE_URL is set.

const RUN = `oreq-${randomUUID().slice(0, 8)}`;
const TENT = { description: "A tent for two", range: null } as const;

function d(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

/** Writes the notifications for real, then fails, so the transaction must roll both back. */
const failingNotifier: Notifier = {
  async notify(tx, input) {
    await prismaNotifier.notify(tx, input);
    throw new Error("notifier failed");
  },
  async notifyMany(tx, inputs) {
    await prismaNotifier.notifyMany(tx, inputs);
    throw new Error("notifier failed");
  },
};

describe.skipIf(!testDatabaseUrl)("open requests (test database)", () => {
  const db = testDatabaseUrl ? createPrismaClient(testDatabaseUrl) : null!;
  const getClient = () => db;

  // Fixtures, recreated for every test:
  //   Alpha: bob (requester, MEMBER), ann (ADMIN), lee (MEMBER)
  //   Beta:  bea (MEMBER)
  //   eve:   a member of no community
  type Ref = { id: string };
  let bob: Ref, ann: Ref, lee: Ref, bea: Ref, eve: Ref;
  let alpha: Ref, beta: Ref;

  async function cleanUp() {
    // Deleting the run's communities and users cascades to memberships, open
    // requests and notifications.
    await db.community.deleteMany({ where: { slug: { startsWith: RUN } } });
    await db.user.deleteMany({ where: { email: { startsWith: RUN } } });
  }

  async function post(
    user: Ref,
    community: Ref = alpha,
    input: { range?: { startDate: Date; endDate: Date } | null } = {},
  ) {
    return createOpenRequest(user, { communityId: community.id, ...TENT, ...input }, getClient);
  }

  async function posted(user: Ref = bob): Promise<string> {
    const result = await post(user);
    if (result === "not_found") throw new Error("fixture: requester should be a member of Alpha");
    return result.id;
  }

  /** The users who got an OPEN_REQUEST_POSTED notice, by name order of the fixture refs. */
  async function recipients(): Promise<string[]> {
    const rows = await db.notification.findMany({
      where: { type: "OPEN_REQUEST_POSTED", user: { email: { startsWith: RUN } } },
      select: { userId: true },
    });
    return rows.map((row) => row.userId).sort();
  }

  beforeEach(async () => {
    vi.useRealTimers();
    await cleanUp();
    [bob, ann, lee, bea, eve] = await Promise.all(
      ["bob", "ann", "lee", "bea", "eve"].map((name) =>
        db.user.create({ data: { email: `${RUN}-${name}@example.test`, name }, select: { id: true } }),
      ),
    );
    [alpha, beta] = await Promise.all(
      ["alpha", "beta"].map((name) =>
        db.community.create({ data: { slug: `${RUN}-${name}`, name: `${RUN} ${name}` }, select: { id: true } }),
      ),
    );
    await db.membership.createMany({
      data: [
        { userId: bob.id, communityId: alpha.id, role: "MEMBER" },
        { userId: ann.id, communityId: alpha.id, role: "ADMIN" },
        { userId: lee.id, communityId: alpha.id, role: "MEMBER" },
        { userId: bea.id, communityId: beta.id, role: "MEMBER" },
      ],
    });
  });

  afterAll(async () => {
    await cleanUp();
    await db.$disconnect();
  });

  describe("createOpenRequest", () => {
    it("stores the request for the requester, in their community, with its expiry", async () => {
      const id = await posted();

      const row = await db.openRequest.findUniqueOrThrow({ where: { id } });
      expect(row).toMatchObject({
        communityId: alpha.id,
        requesterId: bob.id,
        description: "A tent for two",
        startDate: null,
        endDate: null,
        status: "OPEN",
      });
      expect(row.expiresAt.getTime() - row.createdAt.getTime()).toBeGreaterThan(13.9 * 24 * 60 * 60 * 1000);
    });

    it("expires the day after the requested end date", async () => {
      const result = await post(bob, alpha, { range: { startDate: d("2030-06-15"), endDate: d("2030-06-16") } });
      if (result === "not_found") throw new Error("expected a request");

      const row = await db.openRequest.findUniqueOrThrow({ where: { id: result.id } });
      expect(row.startDate).toStrictEqual(d("2030-06-15"));
      expect(row.endDate).toStrictEqual(d("2030-06-16"));
      expect(row.expiresAt).toStrictEqual(d("2030-06-17"));
    });

    it("notifies every other member of the community, admins included, and not the requester", async () => {
      await posted();

      expect(await recipients()).toStrictEqual([ann.id, lee.id].sort());
    });

    it("never notifies members of other communities", async () => {
      await posted();

      expect(await db.notification.count({ where: { userId: { in: [bea.id, eve.id] } } })).toBe(0);
    });

    it("points each notice at the request and the community", async () => {
      const id = await posted();

      const rows = await db.notification.findMany({
        where: { userId: lee.id },
        select: { communityId: true, openRequestId: true, itemId: true },
      });
      expect(rows).toStrictEqual([{ communityId: alpha.id, openRequestId: id, itemId: null }]);
    });

    it("returns not_found and writes nothing for a non-member, even naming a real community", async () => {
      expect(await post(eve)).toBe("not_found");
      expect(await post(bea, alpha)).toBe("not_found");

      expect(await db.openRequest.count({ where: { community: { slug: { startsWith: RUN } } } })).toBe(0);
      expect(await recipients()).toStrictEqual([]);
    });

    it("rolls the request back when notifying fails", async () => {
      await expect(
        createOpenRequest(bob, { communityId: alpha.id, ...TENT }, getClient, failingNotifier),
      ).rejects.toThrow("notifier failed");

      expect(await db.openRequest.count({ where: { requesterId: bob.id } })).toBe(0);
      expect(await recipients()).toStrictEqual([]);
    });

    it("shows the notice to the recipient with the requester's name", async () => {
      await posted();

      const [notice] = await listNotifications(lee, getClient);
      expect(notice).toMatchObject({
        kind: "open_request_posted",
        openRequest: { description: "A tent for two", requesterName: "bob" },
      });
    });
  });

  describe("listOpenRequests", () => {
    it("shows a community's open requests to its members, marking the viewer's own", async () => {
      const id = await posted();

      expect(await listOpenRequests(lee, alpha.id, new Date(), getClient)).toMatchObject([
        { id, description: "A tent for two", requesterName: "bob", mine: false },
      ]);
      expect(await listOpenRequests(bob, alpha.id, new Date(), getClient)).toMatchObject([{ id, mine: true }]);
    });

    it("shows nothing to non-members", async () => {
      await posted();

      expect(await listOpenRequests(bea, alpha.id, new Date(), getClient)).toStrictEqual([]);
      expect(await listOpenRequests(eve, alpha.id, new Date(), getClient)).toStrictEqual([]);
    });

    it("hides expired and closed requests", async () => {
      const expired = await posted();
      const closed = await posted();
      const open = await posted();
      await db.openRequest.update({ where: { id: expired }, data: { expiresAt: new Date(Date.now() - 1000) } });
      await db.openRequest.update({ where: { id: closed }, data: { status: "CLOSED" } });

      const shown = await listOpenRequests(lee, alpha.id, new Date(), getClient);
      expect(shown.map((row) => row.id)).toStrictEqual([open]);
    });
  });

  describe("closeOpenRequest", () => {
    it("lets the requester close their own request", async () => {
      const id = await posted();

      expect(await closeOpenRequest(bob, { communityId: alpha.id, openRequestId: id }, getClient)).toBe("closed");
      expect((await db.openRequest.findUniqueOrThrow({ where: { id } })).status).toBe("CLOSED");
    });

    it("refuses anyone else, admins included, and leaves the request open", async () => {
      const id = await posted();

      for (const user of [lee, ann, bea, eve]) {
        expect(await closeOpenRequest(user, { communityId: alpha.id, openRequestId: id }, getClient)).toBe("not_found");
      }
      expect((await db.openRequest.findUniqueOrThrow({ where: { id } })).status).toBe("OPEN");
    });

    it("refuses a second close and a requester who has left the community", async () => {
      const first = await posted();
      const second = await posted();
      await closeOpenRequest(bob, { communityId: alpha.id, openRequestId: first }, getClient);

      expect(await closeOpenRequest(bob, { communityId: alpha.id, openRequestId: first }, getClient)).toBe("not_found");
      await db.membership.deleteMany({ where: { userId: bob.id, communityId: alpha.id } });
      expect(await closeOpenRequest(bob, { communityId: alpha.id, openRequestId: second }, getClient)).toBe(
        "not_found",
      );
    });
  });
});
