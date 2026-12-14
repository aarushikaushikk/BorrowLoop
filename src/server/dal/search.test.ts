import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";

vi.mock("server-only", () => ({}));

import { SEARCH_CANDIDATE_LIMIT, searchItems } from "./search";

// US-4 AC1 (#10): the search query's shape, against a fake client. The real
// filtering (membership, availability, other communities) is checked against
// Postgres in prisma/search.test.ts.

const { findMany } = vi.hoisted(() => ({ findMany: vi.fn() }));

// Stand-in for the one delegate the module uses (same cast pattern as the other DAL tests).
const fakeDb = { item: { findMany } } as unknown as Pick<PrismaClient, "item">;
const getClient = vi.fn(() => fakeDb);

const USER = { id: "user-1" };
const SATURDAY = new Date("2026-12-19T00:00:00.000Z");
const SUNDAY = new Date("2026-12-20T00:00:00.000Z");

function input(overrides: Partial<Parameters<typeof searchItems>[1]> = {}) {
  return { communityId: "community-1", words: ["drill"], categories: [], range: null, ...overrides };
}

beforeEach(() => {
  findMany.mockReset();
  getClient.mockClear();
  findMany.mockResolvedValue([]);
});

describe("searchItems", () => {
  it("scopes to the community, the session user's membership, published items and items they don't own", async () => {
    await searchItems(USER, input(), getClient);

    const where = findMany.mock.calls[0]?.[0]?.where;
    expect(where).toMatchObject({
      communityId: "community-1",
      community: { memberships: { some: { userId: "user-1" } } },
      status: "PUBLISHED",
      ownerId: { not: "user-1" },
    });
  });

  it("matches each word in the title or description, case-insensitively", async () => {
    await searchItems(USER, input({ words: ["drill", "stud finder"] }), getClient);

    expect(findMany.mock.calls[0]?.[0]?.where?.OR).toStrictEqual([
      { title: { contains: "drill", mode: "insensitive" } },
      { description: { contains: "drill", mode: "insensitive" } },
      { title: { contains: "stud finder", mode: "insensitive" } },
      { description: { contains: "stud finder", mode: "insensitive" } },
    ]);
  });

  it("also matches the synonym categories", async () => {
    await searchItems(USER, input({ words: ["drill"], categories: ["TOOLS"] }), getClient);

    expect(findMany.mock.calls[0]?.[0]?.where?.OR).toContainEqual({ category: { in: ["TOOLS"] } });
  });

  it("has no availability filter without dates", async () => {
    await searchItems(USER, input(), getClient);

    const where = findMany.mock.calls[0]?.[0]?.where;
    expect(where).not.toHaveProperty("loans");
    expect(where).not.toHaveProperty("availability");
  });

  it("excludes items with a reserving loan or a blocked range touching the dates", async () => {
    await searchItems(USER, input({ range: { startDate: SATURDAY, endDate: SUNDAY } }), getClient);

    const where = findMany.mock.calls[0]?.[0]?.where;
    const touching = { startDate: { lte: SUNDAY }, endDate: { gte: SATURDAY } };
    expect(where?.loans).toStrictEqual({
      none: { status: { in: ["ACTIVE", "PICKED_UP", "OVERDUE"] }, ...touching },
    });
    expect(where?.availability).toStrictEqual({ none: touching });
  });

  it("selects only the fields a member may see, newest first, at most SEARCH_CANDIDATE_LIMIT", async () => {
    await searchItems(USER, input(), getClient);

    const query = findMany.mock.calls[0]?.[0];
    expect(query?.select).toStrictEqual({
      id: true,
      title: true,
      description: true,
      category: true,
      condition: true,
      createdAt: true,
    });
    expect(query?.orderBy).toStrictEqual([{ createdAt: "desc" }, { id: "asc" }]);
    expect(SEARCH_CANDIDATE_LIMIT).toBe(50);
    expect(query?.take).toBe(50);
  });

  it("never selects an owner or email", async () => {
    await searchItems(USER, input(), getClient);

    const json = JSON.stringify(findMany.mock.calls[0]?.[0]?.select);
    expect(json).not.toContain("owner");
    expect(json).not.toContain("email");
  });

  it("returns the rows it read", async () => {
    const rows = [{ id: "item-1", title: "Drill" }];
    findMany.mockResolvedValue(rows);

    await expect(searchItems(USER, input(), getClient)).resolves.toBe(rows);
  });

  it("returns nothing without querying when there are no words or categories", async () => {
    await expect(searchItems(USER, input({ words: [], categories: [] }), getClient)).resolves.toStrictEqual([]);
    expect(getClient).not.toHaveBeenCalled();
  });

  it("throws a RangeError for a range that ends before it starts, before any query", async () => {
    await expect(
      searchItems(USER, input({ range: { startDate: SUNDAY, endDate: SATURDAY } }), getClient),
    ).rejects.toThrow(RangeError);
    expect(findMany).not.toHaveBeenCalled();
  });
});
