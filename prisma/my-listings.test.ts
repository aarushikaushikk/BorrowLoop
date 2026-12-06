import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPrismaClient } from "../src/lib/prisma";

vi.mock("server-only", () => ({}));

import { listMyListings } from "@/server/dal/my-listings";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

// Runs only when TEST_DATABASE_URL is set. Never point it at Neon or any
// shared database. Everything here is real: the Prisma query and the
// relation filter that scopes it to the user's own membership.

const RUN = `mine-${randomUUID().slice(0, 8)}`;

describe.skipIf(!testDatabaseUrl)("my listings (test database)", () => {
  const db = testDatabaseUrl ? createPrismaClient(testDatabaseUrl) : null!;
  const getClient = () => db;

  // Fixtures, recreated for every test:
  //   Alpha: lee (MEMBER), mo (MEMBER)    Beta: lee (MEMBER)    carol: no membership in Alpha
  type Ref = { id: string };
  let lee: Ref, mo: Ref, carol: Ref;
  let alpha: Ref, beta: Ref;

  async function cleanUp() {
    // Only rows this file created: deleting its communities removes their
    // memberships and items (onDelete: Cascade).
    await db.community.deleteMany({ where: { slug: { startsWith: RUN } } });
    await db.user.deleteMany({ where: { email: { startsWith: RUN } } });
  }

  async function createItem(
    owner: Ref,
    community: Ref,
    fields: {
      title: string;
      status: "DRAFT" | "PENDING_REVIEW" | "PUBLISHED" | "ARCHIVED";
      submittedAt?: Date | null;
      reviewReason?: string | null;
      reviewNote?: string | null;
    },
  ): Promise<string> {
    const item = await db.item.create({
      data: {
        ownerId: owner.id,
        communityId: community.id,
        title: fields.title,
        description: "A test listing.",
        category: "TOOLS",
        condition: "GOOD",
        status: fields.status,
        submittedAt: fields.submittedAt === undefined ? new Date("2026-12-05T08:00:00Z") : fields.submittedAt,
        reviewReason: fields.reviewReason ?? null,
        reviewNote: fields.reviewNote ?? null,
      },
      select: { id: true },
    });
    return item.id;
  }

  beforeEach(async () => {
    await cleanUp();

    [lee, mo, carol] = await Promise.all(
      ["lee", "mo", "carol"].map((name) =>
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
        { userId: lee.id, communityId: alpha.id, role: "MEMBER" },
        { userId: mo.id, communityId: alpha.id, role: "MEMBER" },
        { userId: lee.id, communityId: beta.id, role: "MEMBER" },
        { userId: carol.id, communityId: beta.id, role: "MEMBER" },
      ],
    });
  });

  // afterEach runs even when an assertion fails, so no test leaves rows behind.
  afterEach(cleanUp);
  afterAll(async () => {
    await cleanUp();
    await db.$disconnect();
  });

  it("lists only the user's own listings in this community", async () => {
    const own = await createItem(lee, alpha, { title: "Lee's drill", status: "PENDING_REVIEW" });
    await createItem(mo, alpha, { title: "Mo's tent", status: "PUBLISHED" });
    await createItem(lee, beta, { title: "Lee's Beta ladder", status: "PUBLISHED" });

    const listings = await listMyListings(lee, alpha.id, getClient);

    expect(listings.map((listing) => listing.id)).toStrictEqual([own]);
  });

  it("leaves out drafts", async () => {
    await createItem(lee, alpha, { title: "Unfinished draft", status: "DRAFT", submittedAt: null });
    const live = await createItem(lee, alpha, { title: "Live drill", status: "PUBLISHED" });

    const listings = await listMyListings(lee, alpha.id, getClient);

    expect(listings.map((listing) => listing.id)).toStrictEqual([live]);
  });

  it("returns each state, with a rejected listing's reason and note", async () => {
    await createItem(lee, alpha, {
      title: "Rejected kettle",
      status: "ARCHIVED",
      submittedAt: new Date("2026-12-05T10:00:00Z"),
      reviewReason: "OTHER",
      reviewNote: "Listed twice.",
    });
    await createItem(lee, alpha, { title: "Live drill", status: "PUBLISHED", submittedAt: new Date("2026-12-05T09:00:00Z") });
    await createItem(lee, alpha, {
      title: "Pending tent",
      status: "PENDING_REVIEW",
      submittedAt: new Date("2026-12-05T08:00:00Z"),
    });

    const listings = await listMyListings(lee, alpha.id, getClient);

    expect(listings.map(({ title, state, reviewReason, reviewNote }) => ({ title, state, reviewReason, reviewNote })))
      .toStrictEqual([
        { title: "Rejected kettle", state: "not_approved", reviewReason: "OTHER", reviewNote: "Listed twice." },
        { title: "Live drill", state: "live", reviewReason: null, reviewNote: null },
        { title: "Pending tent", state: "awaiting_review", reviewReason: null, reviewNote: null },
      ]);
  });

  it("orders newest submittedAt first, with listings that have none last", async () => {
    await createItem(lee, alpha, { title: "Older", status: "PUBLISHED", submittedAt: new Date("2026-12-01T08:00:00Z") });
    await createItem(lee, alpha, { title: "No date", status: "PUBLISHED", submittedAt: null });
    await createItem(lee, alpha, { title: "Newer", status: "PUBLISHED", submittedAt: new Date("2026-12-05T08:00:00Z") });

    const listings = await listMyListings(lee, alpha.id, getClient);

    expect(listings.map((listing) => listing.title)).toStrictEqual(["Newer", "Older", "No date"]);
  });

  it("returns [] for a non-member of the community", async () => {
    await createItem(lee, alpha, { title: "Lee's drill", status: "PUBLISHED" });

    await expect(listMyListings(carol, alpha.id, getClient)).resolves.toStrictEqual([]);
  });

  it("returns [] once the owner has left the community, even for their own listings", async () => {
    await createItem(lee, alpha, { title: "Lee's drill", status: "PUBLISHED" });
    await db.membership.delete({ where: { userId_communityId: { userId: lee.id, communityId: alpha.id } } });

    await expect(listMyListings(lee, alpha.id, getClient)).resolves.toStrictEqual([]);
  });
});
