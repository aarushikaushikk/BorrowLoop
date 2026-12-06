import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { ItemCategory, ItemCondition, ItemStatus } from "@/generated/prisma/enums";

vi.mock("server-only", () => ({}));

import {
  createDraftListing,
  submitDraftListing,
  type DraftListingInput,
  type SubmitDraftInput,
} from "./listing-drafts";

const { create, findFirst, updateMany, findMembership, transaction, txState } = vi.hoisted(() => ({
  create: vi.fn(),
  findFirst: vi.fn(),
  updateMany: vi.fn(),
  findMembership: vi.fn(),
  transaction: vi.fn(),
  /** True while a $transaction callback is running. */
  txState: { active: false, createdInTransaction: [] as boolean[], membershipCheckedInTransaction: [] as boolean[] },
}));

// Stand-in for the delegates the module uses; the generated client type is far
// larger than this fake, hence the cast (same pattern as listings.test.ts).
// `$transaction` runs its callback with the same delegates, so each call can
// record whether it happened inside the transaction.
const fakeDb = {
  item: { create, findFirst, updateMany },
  membership: { findUnique: findMembership },
  $transaction: transaction,
} as unknown as Pick<PrismaClient, "item" | "membership" | "$transaction">;
const getClient = () => fakeDb;

const SESSION_USER = { id: "session-user-1" };
const COMMUNITY_ID = "community-1";
const DRAFT_ID = "draft-1";

const PHOTO = {
  url: "https://res.cloudinary.com/demo/image/upload/v1/borrowloop/items/drill.jpg",
  publicId: "borrowloop/items/drill",
  width: 1200,
  height: 900,
};

const DRAFT_INPUT: DraftListingInput = {
  communityId: COMMUNITY_ID,
  title: "Cordless drill",
  description: "18V cordless drill with two batteries.",
  category: ItemCategory.TOOLS,
  condition: ItemCondition.GOOD,
  photo: PHOTO,
};

const EDITED: SubmitDraftInput = {
  itemId: DRAFT_ID,
  title: "Bosch cordless drill",
  description: "Lender's own description.",
  category: ItemCategory.TOOLS,
  condition: ItemCondition.LIKE_NEW,
};

/** The scope every draft query for SESSION_USER must carry. */
const DRAFT_SCOPE = {
  id: DRAFT_ID,
  ownerId: SESSION_USER.id,
  status: ItemStatus.DRAFT,
  community: { memberships: { some: { userId: SESSION_USER.id } } },
};

beforeEach(() => {
  create.mockReset();
  findFirst.mockReset();
  updateMany.mockReset();
  findMembership.mockReset();
  transaction.mockReset();
  txState.active = false;
  txState.createdInTransaction = [];
  txState.membershipCheckedInTransaction = [];

  create.mockImplementation(async () => {
    txState.createdInTransaction.push(txState.active);
    return { id: DRAFT_ID };
  });
  findMembership.mockImplementation(async () => {
    txState.membershipCheckedInTransaction.push(txState.active);
    return { role: "MEMBER" };
  });
  transaction.mockImplementation(async (run: (tx: typeof fakeDb) => Promise<unknown>) => {
    txState.active = true;
    try {
      return await run(fakeDb);
    } finally {
      txState.active = false;
    }
  });
  findFirst.mockResolvedValue({ flagReason: null });
  updateMany.mockResolvedValue({ count: 1 });
});

describe("createDraftListing", () => {
  it("sets ownerId from the session user, never from input", async () => {
    // Extra fields a tampered caller might pass. Assigned through a variable so
    // TypeScript allows them, the way untyped runtime input would arrive.
    const tampered = { ...DRAFT_INPUT, ownerId: "attacker-id", status: ItemStatus.PUBLISHED };

    await createDraftListing(SESSION_USER, tampered, getClient);

    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ ownerId: SESSION_USER.id }) }),
    );
  });

  it("saves status DRAFT, the fields, and the photo as the cover, and writes no flagReason", async () => {
    const tampered = { ...DRAFT_INPUT, flagReason: "WEAPON", status: ItemStatus.PUBLISHED };

    await createDraftListing(SESSION_USER, tampered, getClient);

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          communityId: COMMUNITY_ID,
          title: DRAFT_INPUT.title,
          description: DRAFT_INPUT.description,
          category: DRAFT_INPUT.category,
          condition: DRAFT_INPUT.condition,
          status: ItemStatus.DRAFT,
          photos: { create: expect.objectContaining({ ...PHOTO, position: 0 }) },
        }),
      }),
    );
    expect(create.mock.calls[0]?.[0]?.data).not.toHaveProperty("flagReason");
  });

  it("returns the new draft's id", async () => {
    await expect(createDraftListing(SESSION_USER, DRAFT_INPUT, getClient)).resolves.toEqual({ id: DRAFT_ID });
  });

  it("checks the session user's membership in the community, and creates the draft, inside one transaction", async () => {
    await createDraftListing(SESSION_USER, DRAFT_INPUT, getClient);

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(findMembership).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId_communityId: { userId: SESSION_USER.id, communityId: COMMUNITY_ID } },
      }),
    );
    expect(txState.membershipCheckedInTransaction).toStrictEqual([true]);
    expect(txState.createdInTransaction).toStrictEqual([true]);
  });

  it("returns 'not_found' and creates nothing when the user isn't a member of the community", async () => {
    findMembership.mockResolvedValue(null);

    await expect(createDraftListing(SESSION_USER, DRAFT_INPUT, getClient)).resolves.toBe("not_found");
    expect(create).not.toHaveBeenCalled();
  });
});

describe("submitDraftListing", () => {
  const NOW = new Date("2026-12-06T10:00:00Z");

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("scopes the update to the draft id, the session user as owner, DRAFT status, and their membership", async () => {
    await submitDraftListing(SESSION_USER, EDITED, getClient);

    expect(updateMany).toHaveBeenCalledTimes(1);
    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: DRAFT_SCOPE }));
  });

  it("writes the lender's edited fields, PENDING_REVIEW and submittedAt, and nothing else from the input", async () => {
    // Fields the form must never be able to set.
    const tampered = {
      ...EDITED,
      ownerId: "attacker-id",
      communityId: "other-community",
      flagReason: null,
      status: ItemStatus.PUBLISHED,
    };

    await submitDraftListing(SESSION_USER, tampered, getClient);

    expect(updateMany).toHaveBeenCalledTimes(1);
    expect(updateMany.mock.calls[0]?.[0]?.data).toStrictEqual({
      title: EDITED.title,
      description: EDITED.description,
      category: EDITED.category,
      condition: EDITED.condition,
      status: ItemStatus.PENDING_REVIEW,
      submittedAt: NOW,
    });
  });

  it("stamps submittedAt with the current time", async () => {
    await submitDraftListing(SESSION_USER, EDITED, getClient);

    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ submittedAt: new Date("2026-12-06T10:00:00Z") }),
      }),
    );
  });

  it("always writes PENDING_REVIEW, whatever flagReason is stored", async () => {
    findFirst.mockResolvedValue({ flagReason: null });

    const result = await submitDraftListing(SESSION_USER, EDITED, getClient);

    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: ItemStatus.PENDING_REVIEW }) }),
    );
    expect(findFirst).not.toHaveBeenCalled();
    expect(result).toBe("submitted");
  });

  // With the scoped where clause, each of these is simply "no matching row".
  // prisma/listing-drafts.test.ts checks the same cases against a real database.
  it.each([
    ["another user's draft"],
    ["a draft that's already submitted"],
    ["a draft in a community the user has left or been removed from"],
  ])("returns 'not_found' when updateMany matches nothing (%s)", async () => {
    updateMany.mockResolvedValue({ count: 0 });

    await expect(submitDraftListing(SESSION_USER, EDITED, getClient)).resolves.toBe("not_found");
  });
});
