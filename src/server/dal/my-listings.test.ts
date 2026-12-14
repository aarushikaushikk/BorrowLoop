import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { ItemStatus } from "@/generated/prisma/enums";

vi.mock("server-only", () => ({}));

import { listMyListings } from "./my-listings";

// US-2 "My listings" (AC9), against a fake client. The real query and its
// relation filters are checked against Postgres in prisma/my-listings.test.ts.

const { findMany } = vi.hoisted(() => ({ findMany: vi.fn() }));

// Stand-in for the one delegate the module uses; the generated client type is
// far larger than this fake, hence the cast (same pattern as listings.test.ts).
const fakeDb = { item: { findMany } } as unknown as Pick<PrismaClient, "item">;
const getClient = () => fakeDb;

const USER = { id: "member-1" };
const COMMUNITY_ID = "community-1";

/** A row as the query selects it. */
function row(overrides: Record<string, unknown> = {}) {
  return {
    id: "item-1",
    title: "Cordless drill",
    status: ItemStatus.PENDING_REVIEW,
    submittedAt: new Date("2026-12-05T08:00:00Z"),
    reviewReason: null,
    reviewNote: null,
    moderationDecisions: [],
    ...overrides,
  };
}

beforeEach(() => {
  findMany.mockReset();
  findMany.mockResolvedValue([]);
});

describe("listMyListings query", () => {
  it("scopes to the session user as owner, the community, their membership, and submitted statuses only (no DRAFT)", async () => {
    await listMyListings(USER, COMMUNITY_ID, getClient);

    expect(findMany).toHaveBeenCalledTimes(1);
    expect(findMany.mock.calls[0]?.[0]?.where).toStrictEqual({
      ownerId: USER.id,
      communityId: COMMUNITY_ID,
      status: { in: [ItemStatus.PENDING_REVIEW, ItemStatus.PUBLISHED, ItemStatus.ARCHIVED] },
      community: { memberships: { some: { userId: USER.id } } },
    });
  });

  it("orders by submittedAt newest first with missing dates last, then createdAt newest first", async () => {
    await listMyListings(USER, COMMUNITY_ID, getClient);

    expect(findMany.mock.calls[0]?.[0]?.orderBy).toStrictEqual([
      { submittedAt: { sort: "desc", nulls: "last" } },
      { createdAt: "desc" },
    ]);
  });

  it("selects only what the page shows", async () => {
    await listMyListings(USER, COMMUNITY_ID, getClient);

    expect(findMany.mock.calls[0]?.[0]?.select).toStrictEqual({
      id: true,
      title: true,
      status: true,
      submittedAt: true,
      reviewReason: true,
      reviewNote: true,
      moderationDecisions: {
        where: { decision: "REMOVE" },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { reason: true, note: true },
      },
    });
  });
});

describe("listMyListings: removed by an admin (US-8)", () => {
  it("shows an archived listing with a REMOVE decision as 'removed', with the admin's reason and note", async () => {
    findMany.mockResolvedValue([
      row({
        status: ItemStatus.ARCHIVED,
        moderationDecisions: [{ reason: "WEAPON", note: "Confirmed replica." }],
      }),
    ]);

    const [listing] = await listMyListings(USER, COMMUNITY_ID, getClient);

    expect(listing).toMatchObject({ state: "removed", removalReason: "WEAPON", removalNote: "Confirmed replica." });
  });

  it("keeps an archived listing without a moderation decision as 'not approved' (initial rejection)", async () => {
    findMany.mockResolvedValue([row({ status: ItemStatus.ARCHIVED, reviewReason: "PHOTO_UNCLEAR", reviewNote: "Blurry." })]);

    const [listing] = await listMyListings(USER, COMMUNITY_ID, getClient);

    expect(listing).toMatchObject({
      state: "not_approved",
      reviewReason: "PHOTO_UNCLEAR",
      reviewNote: "Blurry.",
      removalReason: null,
      removalNote: null,
    });
  });

  it("never shows a live listing as removed", async () => {
    findMany.mockResolvedValue([row({ status: ItemStatus.PUBLISHED, moderationDecisions: [{ reason: "WEAPON", note: null }] })]);

    const [listing] = await listMyListings(USER, COMMUNITY_ID, getClient);

    expect(listing?.state).toBe("live");
  });
});

describe("listMyListings state mapping", () => {
  it.each([
    [ItemStatus.PENDING_REVIEW, "awaiting_review"],
    [ItemStatus.PUBLISHED, "live"],
    [ItemStatus.ARCHIVED, "not_approved"],
  ])("maps %s to %s", async (status, state) => {
    findMany.mockResolvedValue([row({ status })]);

    const [listing] = await listMyListings(USER, COMMUNITY_ID, getClient);

    expect(listing?.state).toBe(state);
  });

  it("returns a rejected listing's reason and note", async () => {
    findMany.mockResolvedValue([
      row({ status: ItemStatus.ARCHIVED, reviewReason: "PHOTO_UNCLEAR", reviewNote: "Please retake it in daylight." }),
    ]);

    await expect(listMyListings(USER, COMMUNITY_ID, getClient)).resolves.toStrictEqual([
      {
        id: "item-1",
        title: "Cordless drill",
        state: "not_approved",
        submittedAt: new Date("2026-12-05T08:00:00Z"),
        reviewReason: "PHOTO_UNCLEAR",
        reviewNote: "Please retake it in daylight.",
        // US-8: no moderation removal, so the removal fields are null.
        removalReason: null,
        removalNote: null,
      },
    ]);
  });

  it("maps an unrecognised stored reason to null, and keeps the note", async () => {
    findMany.mockResolvedValue([
      row({ status: ItemStatus.ARCHIVED, reviewReason: "SAFETY_CHECK_FAILED", reviewNote: "Held by the old check." }),
    ]);

    const [listing] = await listMyListings(USER, COMMUNITY_ID, getClient);

    expect(listing).toMatchObject({ reviewReason: null, reviewNote: "Held by the old check." });
  });

  it("keeps the rows in the order the query returned them", async () => {
    findMany.mockResolvedValue([row({ id: "item-b" }), row({ id: "item-a" })]);

    const listings = await listMyListings(USER, COMMUNITY_ID, getClient);

    expect(listings.map((listing) => listing.id)).toStrictEqual(["item-b", "item-a"]);
  });
});
