import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { ItemCategory, ItemCondition, ItemStatus } from "@/generated/prisma/enums";
import type { ReviewDecision } from "@/lib/items/review-reasons";

vi.mock("server-only", () => ({}));

import { listPendingListings, reviewListing } from "./listing-review";

// US-2 admin review queue (AC4, AC6–AC8), against a fake client. The real
// queries, relation filters and race behaviour are checked against Postgres
// in prisma/listing-review.test.ts.

const { findMany, updateMany } = vi.hoisted(() => ({
  findMany: vi.fn(),
  updateMany: vi.fn(),
}));

// Stand-in for the one delegate the module uses; the generated client type is
// far larger than this fake, hence the cast (same pattern as listings.test.ts).
const fakeDb = { item: { findMany, updateMany } } as unknown as Pick<PrismaClient, "item">;
const getClient = () => fakeDb;

const ADMIN = { id: "admin-1" };
const COMMUNITY_ID = "community-1";
const ITEM_ID = "item-1";
const NOW = new Date("2026-12-06T10:00:00Z");

/** The admin-membership scope every queue query must carry. */
const ADMIN_SCOPE = { memberships: { some: { userId: ADMIN.id, role: "ADMIN" } } };

/** A row as the queue query selects it. */
function row(overrides: Record<string, unknown> = {}) {
  return {
    id: ITEM_ID,
    title: "Cordless drill",
    description: "18V cordless drill with two batteries.",
    category: ItemCategory.TOOLS,
    condition: ItemCondition.GOOD,
    submittedAt: new Date("2026-12-05T08:00:00Z"),
    ownerId: "member-1",
    owner: { name: "Mo" },
    photos: [{ url: "https://res.cloudinary.com/demo/image/upload/v1/drill.png", width: 1200, height: 900 }],
    ...overrides,
  };
}

beforeEach(() => {
  findMany.mockReset();
  updateMany.mockReset();
  findMany.mockResolvedValue([]);
  updateMany.mockResolvedValue({ count: 1 });
});

describe("listPendingListings query", () => {
  it("scopes to the community, PENDING_REVIEW, and an ADMIN membership for the session user", async () => {
    await listPendingListings(ADMIN, COMMUNITY_ID, getClient);

    expect(findMany).toHaveBeenCalledTimes(1);
    expect(findMany.mock.calls[0]?.[0]?.where).toStrictEqual({
      communityId: COMMUNITY_ID,
      status: ItemStatus.PENDING_REVIEW,
      community: ADMIN_SCOPE,
    });
  });

  it("orders by submittedAt ascending, then id ascending", async () => {
    await listPendingListings(ADMIN, COMMUNITY_ID, getClient);

    expect(findMany.mock.calls[0]?.[0]?.orderBy).toStrictEqual([{ submittedAt: "asc" }, { id: "asc" }]);
  });

  it("selects only the owner's name, never the email", async () => {
    await listPendingListings(ADMIN, COMMUNITY_ID, getClient);

    expect(findMany.mock.calls[0]?.[0]?.select?.owner).toStrictEqual({ select: { name: true } });
    expect(JSON.stringify(findMany.mock.calls[0]?.[0])).not.toContain("email");
  });

  it("selects only the photo at position 0", async () => {
    await listPendingListings(ADMIN, COMMUNITY_ID, getClient);

    expect(findMany.mock.calls[0]?.[0]?.select?.photos).toStrictEqual({
      where: { position: 0 },
      take: 1,
      select: { url: true, width: true, height: true },
    });
  });
});

describe("listPendingListings results", () => {
  it("maps each row to a PendingListing", async () => {
    findMany.mockResolvedValue([row()]);

    await expect(listPendingListings(ADMIN, COMMUNITY_ID, getClient)).resolves.toStrictEqual([
      {
        id: ITEM_ID,
        title: "Cordless drill",
        description: "18V cordless drill with two batteries.",
        category: ItemCategory.TOOLS,
        condition: ItemCondition.GOOD,
        submittedAt: new Date("2026-12-05T08:00:00Z"),
        ownerName: "Mo",
        isOwn: false,
        photo: { url: "https://res.cloudinary.com/demo/image/upload/v1/drill.png", width: 1200, height: 900 },
      },
    ]);
  });

  it("sets isOwn when the owner is the session user", async () => {
    findMany.mockResolvedValue([row({ ownerId: ADMIN.id, owner: { name: "Ann" } })]);

    const [listing] = await listPendingListings(ADMIN, COMMUNITY_ID, getClient);

    expect(listing?.isOwn).toBe(true);
  });

  it("gives photo null when the listing has no cover photo", async () => {
    findMany.mockResolvedValue([row({ photos: [] })]);

    const [listing] = await listPendingListings(ADMIN, COMMUNITY_ID, getClient);

    expect(listing?.photo).toBeNull();
  });

  it("falls back to updatedAt when a pending listing has no submittedAt (same rule as the backfill)", async () => {
    findMany.mockResolvedValue([row({ submittedAt: null, updatedAt: new Date("2026-12-04T07:00:00Z") })]);

    const [listing] = await listPendingListings(ADMIN, COMMUNITY_ID, getClient);

    expect(listing?.submittedAt).toStrictEqual(new Date("2026-12-04T07:00:00Z"));
  });

  it("passes a missing owner name through as null", async () => {
    findMany.mockResolvedValue([row({ owner: { name: null } })]);

    const [listing] = await listPendingListings(ADMIN, COMMUNITY_ID, getClient);

    expect(listing?.ownerName).toBeNull();
  });
});

describe("reviewListing", () => {
  const APPROVE: ReviewDecision = { decision: "approve" };
  const REJECT: ReviewDecision = { decision: "reject", reason: "OTHER", note: "Listed twice." };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("scopes the update to the item, the community, PENDING_REVIEW, and an ADMIN membership for the session user", async () => {
    await reviewListing(ADMIN, { communityId: COMMUNITY_ID, itemId: ITEM_ID, decision: APPROVE }, getClient);

    expect(updateMany).toHaveBeenCalledTimes(1);
    expect(updateMany.mock.calls[0]?.[0]?.where).toStrictEqual({
      id: ITEM_ID,
      communityId: COMMUNITY_ID,
      status: ItemStatus.PENDING_REVIEW,
      community: ADMIN_SCOPE,
    });
  });

  it("approves: PUBLISHED, reviewedById from the session, reviewedAt now, and no reason or note", async () => {
    const result = await reviewListing(
      ADMIN,
      { communityId: COMMUNITY_ID, itemId: ITEM_ID, decision: APPROVE },
      getClient,
    );

    expect(updateMany.mock.calls[0]?.[0]?.data).toStrictEqual({
      status: ItemStatus.PUBLISHED,
      reviewedById: ADMIN.id,
      reviewedAt: NOW,
    });
    expect(result).toBe("reviewed");
  });

  it("rejects: ARCHIVED, reviewedById from the session, reviewedAt now, the reason and the note", async () => {
    const result = await reviewListing(
      ADMIN,
      { communityId: COMMUNITY_ID, itemId: ITEM_ID, decision: REJECT },
      getClient,
    );

    expect(updateMany.mock.calls[0]?.[0]?.data).toStrictEqual({
      status: ItemStatus.ARCHIVED,
      reviewedById: ADMIN.id,
      reviewedAt: NOW,
      reviewReason: "OTHER",
      reviewNote: "Listed twice.",
    });
    expect(result).toBe("reviewed");
  });

  it("stores a null note for a rejection without one", async () => {
    await reviewListing(
      ADMIN,
      { communityId: COMMUNITY_ID, itemId: ITEM_ID, decision: { decision: "reject", reason: "PHOTO_UNCLEAR", note: null } },
      getClient,
    );

    expect(updateMany.mock.calls[0]?.[0]?.data).toMatchObject({ reviewReason: "PHOTO_UNCLEAR", reviewNote: null });
  });

  it("takes reviewedById from the session user even when the input carries other ids", async () => {
    // Extra fields a tampered caller might pass, assigned through a variable
    // so TypeScript allows them, the way untyped runtime input would arrive.
    const tampered = {
      communityId: COMMUNITY_ID,
      itemId: ITEM_ID,
      reviewedById: "attacker-id",
      userId: "attacker-id",
      status: ItemStatus.PUBLISHED,
      decision: { decision: "approve" as const, reviewedById: "attacker-id" },
    };

    await reviewListing(ADMIN, tampered, getClient);

    expect(updateMany.mock.calls[0]?.[0]?.data).toStrictEqual({
      status: ItemStatus.PUBLISHED,
      reviewedById: ADMIN.id,
      reviewedAt: NOW,
    });
  });

  it("returns 'not_found' when updateMany matches nothing", async () => {
    updateMany.mockResolvedValue({ count: 0 });

    await expect(
      reviewListing(ADMIN, { communityId: COMMUNITY_ID, itemId: ITEM_ID, decision: APPROVE }, getClient),
    ).resolves.toBe("not_found");
  });
});
