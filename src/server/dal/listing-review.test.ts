import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { ItemCategory, ItemCondition, ItemStatus, NotificationType } from "@/generated/prisma/enums";
import type { ReviewDecision } from "@/lib/items/review-reasons";
import type { Notifier } from "@/server/notifications/notifier";

vi.mock("server-only", () => ({}));

import { listPendingListings, reviewListing } from "./listing-review";

// US-2 admin review queue (AC4, AC6–AC8), against a fake client. The real
// queries, relation filters and race behaviour are checked against Postgres
// in prisma/listing-review.test.ts.

const { findMany, updateMany, findItemOrThrow, transaction, notify, notifyMany, txState } = vi.hoisted(() => ({
  findMany: vi.fn(),
  updateMany: vi.fn(),
  findItemOrThrow: vi.fn(),
  transaction: vi.fn(),
  notify: vi.fn(),
  notifyMany: vi.fn(),
  /** True while a $transaction callback is running. */
  txState: { active: false, decidedInTransaction: [] as boolean[], notifiedInTransaction: [] as boolean[] },
}));

// Stand-in for the delegates the module uses; the generated client type is
// far larger than this fake, hence the cast (same pattern as listings.test.ts).
// `$transaction` runs its callback with the same delegates, so each call can
// record whether it happened inside the transaction.
const fakeDb = {
  item: { findMany, updateMany, findUniqueOrThrow: findItemOrThrow },
  $transaction: transaction,
} as unknown as Pick<PrismaClient, "item" | "$transaction">;
const getClient = () => fakeDb;

/** A mock notifier (#57): tests assert on who is notified and with what. */
const mockNotifier: Notifier = { notify, notifyMany };

/** The listing's owner, as stored on the item row. */
const OWNER_ID = "member-1";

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
    photos: [{ url: "https://res.cloudinary.com/demo/image/upload/v1/drill.png" }],
    ...overrides,
  };
}

beforeEach(() => {
  findMany.mockReset();
  updateMany.mockReset();
  findItemOrThrow.mockReset();
  transaction.mockReset();
  notify.mockReset();
  notifyMany.mockReset();
  txState.active = false;
  txState.decidedInTransaction = [];
  txState.notifiedInTransaction = [];

  findMany.mockResolvedValue([]);
  updateMany.mockImplementation(async () => {
    txState.decidedInTransaction.push(txState.active);
    return { count: 1 };
  });
  findItemOrThrow.mockResolvedValue({ ownerId: OWNER_ID });
  notify.mockImplementation(async () => {
    txState.notifiedInTransaction.push(txState.active);
  });
  transaction.mockImplementation(async (run: (tx: typeof fakeDb) => Promise<unknown>) => {
    txState.active = true;
    try {
      return await run(fakeDb);
    } finally {
      txState.active = false;
    }
  });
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

  it("orders by submittedAt ascending with missing dates first (they're the oldest), then id ascending", async () => {
    await listPendingListings(ADMIN, COMMUNITY_ID, getClient);

    expect(findMany.mock.calls[0]?.[0]?.orderBy).toStrictEqual([
      { submittedAt: { sort: "asc", nulls: "first" } },
      { id: "asc" },
    ]);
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
      select: { url: true },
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
        photo: { url: "https://res.cloudinary.com/demo/image/upload/v1/drill.png" },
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

  /** Reviews ITEM_ID in COMMUNITY_ID as ADMIN. */
  function review(decision: ReviewDecision) {
    return reviewListing(ADMIN, { communityId: COMMUNITY_ID, itemId: ITEM_ID, decision }, getClient, mockNotifier);
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("scopes the update to the item, the community, PENDING_REVIEW, and an ADMIN membership for the session user", async () => {
    await review(APPROVE);

    expect(updateMany).toHaveBeenCalledTimes(1);
    expect(updateMany.mock.calls[0]?.[0]?.where).toStrictEqual({
      id: ITEM_ID,
      communityId: COMMUNITY_ID,
      status: ItemStatus.PENDING_REVIEW,
      community: ADMIN_SCOPE,
    });
  });

  it("approves: PUBLISHED, reviewedById from the session, reviewedAt now, and no reason or note", async () => {
    const result = await review(APPROVE);

    expect(updateMany.mock.calls[0]?.[0]?.data).toStrictEqual({
      status: ItemStatus.PUBLISHED,
      reviewedById: ADMIN.id,
      reviewedAt: NOW,
    });
    expect(result).toBe("reviewed");
  });

  it("rejects: ARCHIVED, reviewedById from the session, reviewedAt now, the reason and the note", async () => {
    const result = await review(REJECT);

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
    await review({ decision: "reject", reason: "PHOTO_UNCLEAR", note: null });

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

    await reviewListing(ADMIN, tampered, getClient, mockNotifier);

    expect(updateMany.mock.calls[0]?.[0]?.data).toStrictEqual({
      status: ItemStatus.PUBLISHED,
      reviewedById: ADMIN.id,
      reviewedAt: NOW,
    });
  });

  it("returns 'not_found' when updateMany matches nothing", async () => {
    updateMany.mockResolvedValue({ count: 0 });

    await expect(review(APPROVE)).resolves.toBe("not_found");
  });
});

// #57: when an admin approves or rejects a listing, its lender is notified in
// the same transaction. The recipient is the owner on the item row, never
// anything from the input. The reason and note aren't copied into the
// notification: they're final on the item and joined in when it's shown.
describe("reviewListing notifies the lender", () => {
  const APPROVE: ReviewDecision = { decision: "approve" };
  const REJECT: ReviewDecision = { decision: "reject", reason: "PHOTO_UNCLEAR", note: "Too dark to see." };

  /** Reviews ITEM_ID in COMMUNITY_ID as ADMIN, with the mock notifier. */
  function review(decision: ReviewDecision) {
    return reviewListing(ADMIN, { communityId: COMMUNITY_ID, itemId: ITEM_ID, decision }, getClient, mockNotifier);
  }

  it("records the decision inside a transaction", async () => {
    await review(APPROVE);

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(txState.decidedInTransaction).toStrictEqual([true]);
  });

  it("reads the recipient from the item row", async () => {
    await review(APPROVE);

    expect(findItemOrThrow).toHaveBeenCalledTimes(1);
    expect(findItemOrThrow).toHaveBeenCalledWith({ where: { id: ITEM_ID }, select: { ownerId: true } });
  });

  it("notifies the owner with LISTING_APPROVED on approve, inside the transaction", async () => {
    await expect(review(APPROVE)).resolves.toBe("reviewed");

    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(fakeDb, {
      type: NotificationType.LISTING_APPROVED,
      userId: OWNER_ID,
      communityId: COMMUNITY_ID,
      itemId: ITEM_ID,
    });
    expect(txState.notifiedInTransaction).toStrictEqual([true]);
    expect(notifyMany).not.toHaveBeenCalled();
  });

  it("notifies the owner with LISTING_REJECTED on reject, inside the transaction", async () => {
    await expect(review(REJECT)).resolves.toBe("reviewed");

    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(fakeDb, {
      type: NotificationType.LISTING_REJECTED,
      userId: OWNER_ID,
      communityId: COMMUNITY_ID,
      itemId: ITEM_ID,
    });
    expect(txState.notifiedInTransaction).toStrictEqual([true]);
  });

  it("ignores any recipient passed in the input", async () => {
    const tampered = {
      communityId: COMMUNITY_ID,
      itemId: ITEM_ID,
      ownerId: "attacker-id",
      userId: "attacker-id",
      decision: { decision: "approve" as const, userId: "attacker-id" },
    };

    await reviewListing(ADMIN, tampered, getClient, mockNotifier);

    expect(notify.mock.calls[0]?.[1]?.userId).toBe(OWNER_ID);
  });

  it("still notifies the owner when an admin reviews their own listing", async () => {
    findItemOrThrow.mockResolvedValue({ ownerId: ADMIN.id });

    await review(APPROVE);

    expect(notify).toHaveBeenCalledWith(fakeDb, expect.objectContaining({ userId: ADMIN.id }));
  });

  it("looks up and notifies nobody when the decision matched nothing", async () => {
    updateMany.mockResolvedValue({ count: 0 });

    await expect(review(REJECT)).resolves.toBe("not_found");
    expect(findItemOrThrow).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it("fails the decision when notifying fails, so the transaction rolls back", async () => {
    notify.mockRejectedValue(new Error("insert failed"));

    await expect(review(APPROVE)).rejects.toThrow("insert failed");
  });
});
