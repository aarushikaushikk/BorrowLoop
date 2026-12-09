import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPrismaClient } from "../src/lib/prisma";

vi.mock("server-only", () => ({}));

import { createDraftListing, submitDraftListing } from "@/server/dal/listing-drafts";
import { reviewListing } from "@/server/dal/listing-review";
import {
  countUnreadNotifications,
  listNotifications,
  markNotificationsRead,
} from "@/server/dal/notifications";
import { prismaNotifier, type Notifier } from "@/server/notifications/notifier";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

// #57 in-app notifications against a real Postgres. Runs only when
// TEST_DATABASE_URL is set; never point it at Neon or any shared database.
// Everything is real: the interactive transactions, the rollbacks, and the
// relation filters that scope recipients and readers.

const RUN = `ntf-${randomUUID().slice(0, 8)}`;

const PHOTO = {
  url: "https://res.cloudinary.com/demo/image/upload/v1/borrowloop/test/drill.png",
  publicId: `borrowloop/test/${RUN}-drill`,
  width: 1,
  height: 1,
};

const LISTING = {
  title: "Cordless drill",
  description: "18V cordless drill with two batteries.",
  category: "TOOLS" as const,
  condition: "GOOD" as const,
};

const APPROVE = { decision: "approve" } as const;
const REJECT = { decision: "reject", reason: "PHOTO_UNCLEAR", note: "Too dark to see." } as const;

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

describe.skipIf(!testDatabaseUrl)("notifications (test database)", () => {
  const db = testDatabaseUrl ? createPrismaClient(testDatabaseUrl) : null!;
  const getClient = () => db;

  // Fixtures, recreated for every test:
  //   Alpha: ann (ADMIN), abe (ADMIN), mo (MEMBER, the lender), lee (MEMBER)
  //   Beta:  bea (ADMIN)
  type Ref = { id: string };
  let ann: Ref, abe: Ref, mo: Ref, lee: Ref, bea: Ref;
  let alpha: Ref, beta: Ref;

  async function cleanUp() {
    // Only rows this file created: deleting its communities and users removes
    // their memberships, items, photos and notifications (onDelete: Cascade).
    await db.community.deleteMany({ where: { slug: { startsWith: RUN } } });
    await db.user.deleteMany({ where: { email: { startsWith: RUN } } });
  }

  /** Creates a DRAFT for `owner` in Alpha through the real data layer. */
  async function draftFor(owner: Ref): Promise<string> {
    const created = await createDraftListing(owner, { communityId: alpha.id, ...LISTING, photo: PHOTO }, getClient);
    if (created === "not_found") throw new Error("fixture: owner should be a member of Alpha");
    return created.id;
  }

  /** Creates and submits a listing for `owner` in Alpha, so it awaits review. */
  async function submittedFor(owner: Ref): Promise<string> {
    const itemId = await draftFor(owner);
    const result = await submitDraftListing(owner, { itemId, ...LISTING }, getClient);
    if (result !== "submitted") throw new Error("fixture: submit should succeed");
    return itemId;
  }

  /** Every notification row for this run's users, as recipient → type → item. */
  async function notificationRows() {
    return db.notification.findMany({
      where: { user: { email: { startsWith: RUN } } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { userId: true, communityId: true, type: true, itemId: true, readAt: true },
    });
  }

  /** The notifications `user` received, by type. */
  async function typesFor(user: Ref): Promise<string[]> {
    const rows = await db.notification.findMany({ where: { userId: user.id }, select: { type: true } });
    return rows.map((row) => row.type).sort();
  }

  beforeEach(async () => {
    await cleanUp();

    [ann, abe, mo, lee, bea] = await Promise.all(
      ["ann", "abe", "mo", "lee", "bea"].map((name) =>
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
        { userId: ann.id, communityId: alpha.id, role: "ADMIN" },
        { userId: abe.id, communityId: alpha.id, role: "ADMIN" },
        { userId: mo.id, communityId: alpha.id, role: "MEMBER" },
        { userId: lee.id, communityId: alpha.id, role: "MEMBER" },
        { userId: bea.id, communityId: beta.id, role: "ADMIN" },
      ],
    });
  });

  // afterEach runs even when an assertion fails, so no test leaves rows behind.
  afterEach(cleanUp);
  afterAll(async () => {
    await cleanUp();
    await db.$disconnect();
  });

  describe("submitting a listing", () => {
    it("notifies each of that community's admins, and nobody else", async () => {
      const itemId = await submittedFor(mo);

      const rows = await notificationRows();
      expect(rows.map((row) => row.userId).sort()).toStrictEqual([ann.id, abe.id].sort());
      for (const row of rows) {
        expect(row).toMatchObject({ communityId: alpha.id, type: "LISTING_SUBMITTED", itemId, readAt: null });
      }
      expect(await typesFor(mo)).toStrictEqual([]);
      expect(await typesFor(lee)).toStrictEqual([]);
      expect(await typesFor(bea)).toStrictEqual([]);
    });

    it("doesn't notify an admin about their own listing", async () => {
      await submittedFor(ann);

      expect(await typesFor(ann)).toStrictEqual([]);
      expect(await typesFor(abe)).toStrictEqual(["LISTING_SUBMITTED"]);
    });

    it("rolls back the submission and its notifications when notifying fails", async () => {
      const itemId = await draftFor(mo);

      await expect(
        submitDraftListing(mo, { itemId, ...LISTING }, getClient, failingNotifier),
      ).rejects.toThrow("notifier failed");

      const item = await db.item.findUniqueOrThrow({ where: { id: itemId }, select: { status: true, submittedAt: true } });
      expect(item).toStrictEqual({ status: "DRAFT", submittedAt: null });
      expect(await notificationRows()).toStrictEqual([]);
    });

    it("notifies nobody when another member tries to submit the lender's draft", async () => {
      const itemId = await draftFor(mo);

      await expect(submitDraftListing(lee, { itemId, ...LISTING }, getClient)).resolves.toBe("not_found");

      expect(await notificationRows()).toStrictEqual([]);
    });
  });

  describe("reviewing a listing", () => {
    it("tells the lender their listing was approved, in the same commit as the decision", async () => {
      const itemId = await submittedFor(mo);

      await expect(
        reviewListing(ann, { communityId: alpha.id, itemId, decision: APPROVE }, getClient),
      ).resolves.toBe("reviewed");

      const item = await db.item.findUniqueOrThrow({ where: { id: itemId }, select: { status: true } });
      expect(item.status).toBe("PUBLISHED");
      expect(await typesFor(mo)).toStrictEqual(["LISTING_APPROVED"]);
    });

    it("tells the lender their listing was rejected, and the page shows the reason and note", async () => {
      const itemId = await submittedFor(mo);

      await reviewListing(ann, { communityId: alpha.id, itemId, decision: REJECT }, getClient);

      const notices = await listNotifications(mo, getClient);
      expect(notices).toHaveLength(1);
      expect(notices[0]).toMatchObject({
        kind: "listing_rejected",
        read: false,
        community: { id: alpha.id },
        listing: { id: itemId, title: LISTING.title, reason: "PHOTO_UNCLEAR", note: "Too dark to see." },
      });
    });

    it("sends no second notification for a second decision, and the first stays", async () => {
      const itemId = await submittedFor(mo);
      await reviewListing(ann, { communityId: alpha.id, itemId, decision: APPROVE }, getClient);

      await expect(
        reviewListing(abe, { communityId: alpha.id, itemId, decision: REJECT }, getClient),
      ).resolves.toBe("not_found");

      expect(await typesFor(mo)).toStrictEqual(["LISTING_APPROVED"]);
    });

    it("notifies nobody when an admin of another community tries to decide", async () => {
      const itemId = await submittedFor(mo);

      await expect(
        reviewListing(bea, { communityId: alpha.id, itemId, decision: APPROVE }, getClient),
      ).resolves.toBe("not_found");

      expect(await typesFor(mo)).toStrictEqual([]);
      const item = await db.item.findUniqueOrThrow({ where: { id: itemId }, select: { status: true } });
      expect(item.status).toBe("PENDING_REVIEW");
    });

    it("rolls back the decision and its notification when notifying fails", async () => {
      const itemId = await submittedFor(mo);

      await expect(
        reviewListing(ann, { communityId: alpha.id, itemId, decision: APPROVE }, getClient, failingNotifier),
      ).rejects.toThrow("notifier failed");

      const item = await db.item.findUniqueOrThrow({
        where: { id: itemId },
        select: { status: true, reviewedById: true, reviewedAt: true },
      });
      expect(item).toStrictEqual({ status: "PENDING_REVIEW", reviewedById: null, reviewedAt: null });
      expect(await typesFor(mo)).toStrictEqual([]);
    });

    it("shows the admin's submission notice as already reviewed once decided", async () => {
      const itemId = await submittedFor(mo);
      await reviewListing(abe, { communityId: alpha.id, itemId, decision: APPROVE }, getClient);

      const notices = await listNotifications(ann, getClient);
      expect(notices).toHaveLength(1);
      expect(notices[0]).toMatchObject({
        kind: "listing_submitted",
        listing: { id: itemId, lenderName: "mo", awaitingReview: false },
      });
    });
  });

  describe("reading notifications", () => {
    it("never shows, counts or marks another user's notifications", async () => {
      const itemId = await submittedFor(mo);
      await reviewListing(ann, { communityId: alpha.id, itemId, decision: APPROVE }, getClient);

      expect(await listNotifications(lee, getClient)).toStrictEqual([]);
      expect(await countUnreadNotifications(lee, getClient)).toBe(0);
      await expect(markNotificationsRead(lee, new Date("2099-01-01T00:00:00Z"), getClient)).resolves.toBe(0);

      expect(await countUnreadNotifications(mo, getClient)).toBe(1);
    });

    it("hides a community's notifications once the user is no longer a member", async () => {
      const itemId = await submittedFor(mo);
      await reviewListing(ann, { communityId: alpha.id, itemId, decision: APPROVE }, getClient);

      await db.membership.delete({ where: { userId_communityId: { userId: mo.id, communityId: alpha.id } } });

      expect(await listNotifications(mo, getClient)).toStrictEqual([]);
      expect(await countUnreadNotifications(mo, getClient)).toBe(0);
    });

    it("marks only notifications created up to the given time, leaving newer ones unread", async () => {
      const itemId = await submittedFor(mo);
      const older = new Date("2026-12-08T09:00:00Z");
      const newer = new Date("2026-12-08T10:00:00Z");
      await db.notification.createMany({
        data: [
          { userId: mo.id, communityId: alpha.id, type: "LISTING_APPROVED", itemId, createdAt: older },
          { userId: mo.id, communityId: alpha.id, type: "LISTING_APPROVED", itemId, createdAt: newer },
        ],
      });

      await expect(markNotificationsRead(mo, older, getClient)).resolves.toBe(1);

      expect(await countUnreadNotifications(mo, getClient)).toBe(1);
      const notices = await listNotifications(mo, getClient);
      expect(notices.map((n) => [n.createdAt.toISOString(), n.read])).toStrictEqual([
        [newer.toISOString(), false],
        [older.toISOString(), true],
      ]);
    });

    it("lists the user's notifications newest first", async () => {
      const first = await submittedFor(mo);
      const second = await submittedFor(mo);
      await reviewListing(ann, { communityId: alpha.id, itemId: first, decision: APPROVE }, getClient);
      await reviewListing(ann, { communityId: alpha.id, itemId: second, decision: REJECT }, getClient);

      const notices = await listNotifications(mo, getClient);

      expect(notices.map((n) => n.kind)).toStrictEqual(["listing_rejected", "listing_approved"]);
    });
  });
});
