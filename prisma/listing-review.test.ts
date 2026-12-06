import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPrismaClient } from "../src/lib/prisma";

vi.mock("server-only", () => ({}));

import { listPendingListings, reviewListing } from "@/server/dal/listing-review";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

// Runs only when TEST_DATABASE_URL is set. Never point it at Neon or any
// shared database. Everything here is real: the Prisma queries and the
// relation filters that scope the queue to a community's admin.

const RUN = `rev-${randomUUID().slice(0, 8)}`;

const APPROVE = { decision: "approve" } as const;

const LISTING = {
  description: "A listing awaiting review.",
  category: "TOOLS" as const,
  condition: "GOOD" as const,
};

describe.skipIf(!testDatabaseUrl)("listing review queue (test database)", () => {
  const db = testDatabaseUrl ? createPrismaClient(testDatabaseUrl) : null!;
  const getClient = () => db;

  // Fixtures, recreated for every test:
  //   Alpha: ann (ADMIN), mo (MEMBER), lee (MEMBER)
  //   Beta:  bea (ADMIN)
  type Ref = { id: string };
  let ann: Ref, mo: Ref, lee: Ref, bea: Ref;
  let alpha: Ref, beta: Ref;

  async function cleanUp() {
    // Only rows this file created: deleting its communities removes their
    // memberships, items and photos (onDelete: Cascade).
    await db.community.deleteMany({ where: { slug: { startsWith: RUN } } });
    await db.user.deleteMany({ where: { email: { startsWith: RUN } } });
  }

  /** Creates an item directly, bypassing the data layer under test. */
  async function createItem(
    owner: Ref,
    community: Ref,
    fields: {
      id?: string;
      title?: string;
      status?: "DRAFT" | "PENDING_REVIEW" | "PUBLISHED" | "ARCHIVED";
      submittedAt?: Date | null;
      flagReason?: string | null;
      withPhoto?: boolean;
    } = {},
  ): Promise<string> {
    const { withPhoto = true, ...rest } = fields;
    const item = await db.item.create({
      data: {
        ...(rest.id ? { id: rest.id } : {}),
        ownerId: owner.id,
        communityId: community.id,
        title: rest.title ?? "Cordless drill",
        ...LISTING,
        status: rest.status ?? "PENDING_REVIEW",
        submittedAt: rest.submittedAt === undefined ? new Date("2026-12-05T08:00:00Z") : rest.submittedAt,
        flagReason: rest.flagReason ?? null,
        ...(withPhoto
          ? {
              photos: {
                create: {
                  url: "https://res.cloudinary.com/demo/image/upload/v1/borrowloop/test/drill.png",
                  publicId: `borrowloop/test/${RUN}-${randomUUID().slice(0, 8)}`,
                  width: 1,
                  height: 1,
                  position: 0,
                },
              },
            }
          : {}),
      },
      select: { id: true },
    });
    return item.id;
  }

  async function readItem(id: string) {
    return db.item.findUniqueOrThrow({
      where: { id },
      select: {
        status: true,
        reviewedById: true,
        reviewedAt: true,
        reviewReason: true,
        reviewNote: true,
        title: true,
        flagReason: true,
      },
    });
  }

  beforeEach(async () => {
    await cleanUp();

    [ann, mo, lee, bea] = await Promise.all(
      ["ann", "mo", "lee", "bea"].map((name) =>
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

  describe("listing the queue", () => {
    it("lists the community's pending listings for its admin, with the owner's name and cover photo", async () => {
      const itemId = await createItem(mo, alpha);

      const queue = await listPendingListings(ann, alpha.id, getClient);

      expect(queue).toHaveLength(1);
      expect(queue[0]).toMatchObject({
        id: itemId,
        ownerName: "mo",
        isOwn: false,
        submittedAt: new Date("2026-12-05T08:00:00Z"),
        photo: { url: expect.stringContaining("res.cloudinary.com") },
      });
      expect(JSON.stringify(queue)).not.toContain("@example.test");
    });

    it("orders the queue by oldest submittedAt first, then by id", async () => {
      await createItem(mo, alpha, { id: `${RUN}-newest`, submittedAt: new Date("2026-12-05T12:00:00Z") });
      await createItem(lee, alpha, { id: `${RUN}-tie-b`, submittedAt: new Date("2026-12-05T09:00:00Z") });
      await createItem(mo, alpha, { id: `${RUN}-oldest`, submittedAt: new Date("2026-12-04T09:00:00Z") });
      await createItem(lee, alpha, { id: `${RUN}-tie-a`, submittedAt: new Date("2026-12-05T09:00:00Z") });

      const queue = await listPendingListings(ann, alpha.id, getClient);

      expect(queue.map((listing) => listing.id)).toStrictEqual([
        `${RUN}-oldest`,
        `${RUN}-tie-a`,
        `${RUN}-tie-b`,
        `${RUN}-newest`,
      ]);
    });

    // A pending listing with no submittedAt predates the column (the backfill
    // should leave none), so it has waited longest and goes first.
    it("lists a pending listing with no submittedAt first", async () => {
      await createItem(mo, alpha, { id: `${RUN}-dated`, submittedAt: new Date("2026-12-04T09:00:00Z") });
      await createItem(lee, alpha, { id: `${RUN}-undated`, submittedAt: null });

      const queue = await listPendingListings(ann, alpha.id, getClient);

      expect(queue.map((listing) => listing.id)).toStrictEqual([`${RUN}-undated`, `${RUN}-dated`]);
    });

    it("never lists DRAFT, PUBLISHED or ARCHIVED items", async () => {
      const pendingId = await createItem(mo, alpha);
      await createItem(mo, alpha, { status: "DRAFT", submittedAt: null });
      await createItem(lee, alpha, { status: "PUBLISHED" });
      await createItem(lee, alpha, { status: "ARCHIVED" });

      const queue = await listPendingListings(ann, alpha.id, getClient);

      expect(queue.map((listing) => listing.id)).toStrictEqual([pendingId]);
    });

    it("gives photo null for a pending listing with no photo", async () => {
      await createItem(mo, alpha, { withPhoto: false });

      const [listing] = await listPendingListings(ann, alpha.id, getClient);

      expect(listing?.photo).toBeNull();
    });

    it("returns [] for an admin of another community", async () => {
      await createItem(mo, alpha);

      await expect(listPendingListings(bea, alpha.id, getClient)).resolves.toStrictEqual([]);
    });

    it("returns [] for a member who isn't an admin", async () => {
      await createItem(lee, alpha);

      await expect(listPendingListings(mo, alpha.id, getClient)).resolves.toStrictEqual([]);
    });
  });

  describe("deciding", () => {
    it("approves: PUBLISHED, with reviewedById = the admin and reviewedAt set", async () => {
      const itemId = await createItem(mo, alpha);

      await expect(
        reviewListing(ann, { communityId: alpha.id, itemId, decision: APPROVE }, getClient),
      ).resolves.toBe("reviewed");

      const item = await readItem(itemId);
      expect(item).toMatchObject({ status: "PUBLISHED", reviewedById: ann.id, reviewReason: null, reviewNote: null });
      expect(item.reviewedAt).toBeInstanceOf(Date);
    });

    it("rejects with OTHER and a note: ARCHIVED, with the reason and note stored", async () => {
      const itemId = await createItem(mo, alpha);

      await expect(
        reviewListing(
          ann,
          { communityId: alpha.id, itemId, decision: { decision: "reject", reason: "OTHER", note: "Listed twice." } },
          getClient,
        ),
      ).resolves.toBe("reviewed");

      const item = await readItem(itemId);
      expect(item).toMatchObject({
        status: "ARCHIVED",
        reviewedById: ann.id,
        reviewReason: "OTHER",
        reviewNote: "Listed twice.",
      });
      expect(item.reviewedAt).toBeInstanceOf(Date);
    });

    it("returns 'not_found' for a second decision on the same item, and keeps the first", async () => {
      const itemId = await createItem(mo, alpha);
      await reviewListing(ann, { communityId: alpha.id, itemId, decision: APPROVE }, getClient);
      const afterFirst = await readItem(itemId);

      await expect(
        reviewListing(
          ann,
          { communityId: alpha.id, itemId, decision: { decision: "reject", reason: "WEAPON", note: null } },
          getClient,
        ),
      ).resolves.toBe("not_found");
      await expect(readItem(itemId)).resolves.toStrictEqual(afterFirst);
    });

    it("lets the admin approve their own listing, recorded with reviewedById = ownerId", async () => {
      const itemId = await createItem(ann, alpha);

      const [listing] = await listPendingListings(ann, alpha.id, getClient);
      expect(listing).toMatchObject({ id: itemId, isOwn: true });

      await expect(
        reviewListing(ann, { communityId: alpha.id, itemId, decision: APPROVE }, getClient),
      ).resolves.toBe("reviewed");
      await expect(readItem(itemId)).resolves.toMatchObject({ status: "PUBLISHED", reviewedById: ann.id });
    });
  });

  describe("access", () => {
    it("returns 'not_found' for an admin of another community, and leaves the item unchanged", async () => {
      const itemId = await createItem(mo, alpha);
      const before = await readItem(itemId);

      await expect(
        reviewListing(bea, { communityId: alpha.id, itemId, decision: APPROVE }, getClient),
      ).resolves.toBe("not_found");
      // Naming her own community doesn't help: the item isn't in it.
      await expect(
        reviewListing(bea, { communityId: beta.id, itemId, decision: APPROVE }, getClient),
      ).resolves.toBe("not_found");
      await expect(readItem(itemId)).resolves.toStrictEqual(before);
    });

    it("returns 'not_found' for a member who isn't an admin, and leaves the item unchanged", async () => {
      const itemId = await createItem(lee, alpha);
      const before = await readItem(itemId);

      await expect(
        reviewListing(mo, { communityId: alpha.id, itemId, decision: APPROVE }, getClient),
      ).resolves.toBe("not_found");
      await expect(readItem(itemId)).resolves.toStrictEqual(before);
    });

    // Review Focus 2: the queue was loaded while Ann was an admin; she is
    // demoted before she submits her decision.
    it("returns 'not_found' when the admin was demoted after loading the queue, and leaves the item unchanged", async () => {
      const itemId = await createItem(mo, alpha);
      await expect(listPendingListings(ann, alpha.id, getClient)).resolves.toHaveLength(1);
      const before = await readItem(itemId);

      await db.membership.update({
        where: { userId_communityId: { userId: ann.id, communityId: alpha.id } },
        data: { role: "MEMBER" },
      });

      await expect(
        reviewListing(ann, { communityId: alpha.id, itemId, decision: APPROVE }, getClient),
      ).resolves.toBe("not_found");
      await expect(readItem(itemId)).resolves.toStrictEqual(before);
      await expect(listPendingListings(ann, alpha.id, getClient)).resolves.toStrictEqual([]);
    });
  });

  // Review Focus 5: listings held before this change carry
  // flagReason = "SAFETY_CHECK_FAILED" and a backfilled submittedAt.
  describe("listings held before the change", () => {
    it("lists a legacy SAFETY_CHECK_FAILED listing and lets the admin approve it", async () => {
      const itemId = await createItem(mo, alpha, {
        flagReason: "SAFETY_CHECK_FAILED",
        submittedAt: new Date("2026-12-01T09:00:00Z"),
      });

      const queue = await listPendingListings(ann, alpha.id, getClient);
      expect(queue.map((listing) => listing.id)).toStrictEqual([itemId]);

      await expect(
        reviewListing(ann, { communityId: alpha.id, itemId, decision: APPROVE }, getClient),
      ).resolves.toBe("reviewed");
      await expect(readItem(itemId)).resolves.toMatchObject({
        status: "PUBLISHED",
        reviewedById: ann.id,
        flagReason: "SAFETY_CHECK_FAILED",
      });
    });
  });
});
