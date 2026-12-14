import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { LoanStatus } from "../src/generated/prisma/enums";
import { createPrismaClient } from "../src/lib/prisma";

vi.mock("server-only", () => ({}));

import { searchItems, type SearchItemsInput } from "@/server/dal/search";
import { expandTerms } from "@/server/domain/search/expand-terms";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

// US-4 AC1 (#10) against a real Postgres: "something to hang shelves this
// Saturday" finds a drill and a stud finder free that day, and nothing the
// borrower can't see or borrow. Runs only when TEST_DATABASE_URL is set.

const RUN = `srch-${randomUUID().slice(0, 8)}`;
const SATURDAY = "2030-06-15";

function d(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

describe.skipIf(!testDatabaseUrl)("searchItems (test database)", () => {
  const db = testDatabaseUrl ? createPrismaClient(testDatabaseUrl) : null!;
  const getClient = () => db;

  // Fixtures, recreated for every test:
  //   Alpha: lena (lender), bob (borrower)
  //   Beta:  bea (lender), with a drill Bob must never see
  //   eve:   a member of no community
  type Ref = { id: string };
  let lena: Ref, bob: Ref, bea: Ref, eve: Ref;
  let alpha: Ref, beta: Ref;

  async function cleanUp() {
    // Loans restrict deleting their request, item and users, so they go first.
    await db.loan.deleteMany({ where: { item: { community: { slug: { startsWith: RUN } } } } });
    await db.community.deleteMany({ where: { slug: { startsWith: RUN } } });
    await db.user.deleteMany({ where: { email: { startsWith: RUN } } });
  }

  async function item(
    owner: Ref,
    community: Ref,
    title: string,
    overrides: {
      status?: "PUBLISHED" | "DRAFT" | "PENDING_REVIEW" | "ARCHIVED";
      category?: "TOOLS" | "OUTDOOR";
      description?: string;
    } = {},
  ) {
    return db.item.create({
      data: {
        ownerId: owner.id,
        communityId: community.id,
        title,
        description: overrides.description ?? "Works well",
        category: overrides.category ?? "TOOLS",
        condition: "GOOD",
        status: overrides.status ?? "PUBLISHED",
      },
      select: { id: true },
    });
  }

  async function loanOn(target: Ref, status: LoanStatus, start = SATURDAY, end = SATURDAY) {
    const request = await db.borrowRequest.create({
      data: { itemId: target.id, borrowerId: bob.id, startDate: d(start), endDate: d(end), status: "APPROVED" },
      select: { id: true },
    });
    await db.loan.create({
      data: {
        requestId: request.id,
        itemId: target.id,
        borrowerId: bob.id,
        lenderId: lena.id,
        startDate: d(start),
        endDate: d(end),
        status,
      },
    });
  }

  /** What the page sends for "something to hang shelves this Saturday". */
  function hangShelvesOnSaturday(): SearchItemsInput {
    const expanded = expandTerms(["hang", "shelves"]);
    return {
      communityId: alpha.id,
      words: expanded.searchWords,
      categories: expanded.categories,
      range: { startDate: d(SATURDAY), endDate: d(SATURDAY) },
    };
  }

  async function titlesFor(user: Ref, input: SearchItemsInput = hangShelvesOnSaturday()): Promise<string[]> {
    const found = await searchItems(user, input, getClient);
    return found.map((row) => row.title).sort();
  }

  beforeEach(async () => {
    await cleanUp();
    [lena, bob, bea, eve] = await Promise.all(
      ["lena", "bob", "bea", "eve"].map((name) =>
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
        { userId: lena.id, communityId: alpha.id },
        { userId: bob.id, communityId: alpha.id },
        { userId: bea.id, communityId: beta.id },
      ],
    });
  });

  afterAll(async () => {
    await cleanUp();
    await db.$disconnect();
  });

  it("finds a drill and a stud finder free on Saturday", async () => {
    await item(lena, alpha, "Cordless drill");
    await item(lena, alpha, "Stud finder");
    await item(lena, alpha, "Camping tent", { category: "OUTDOOR" });

    expect(await titlesFor(bob)).toStrictEqual(["Cordless drill", "Stud finder"]);
  });

  it("matches the description, case-insensitively", async () => {
    await item(lena, alpha, "Toolbox", { category: "OUTDOOR", description: "Has a small LEVEL inside" });

    expect(await titlesFor(bob)).toStrictEqual(["Toolbox"]);
  });

  it("excludes an item blocked on Saturday, but not one blocked the day before", async () => {
    const blocked = await item(lena, alpha, "Blocked drill");
    const blockedFriday = await item(lena, alpha, "Friday drill");
    await db.availability.create({
      data: { itemId: blocked.id, startDate: d("2030-06-14"), endDate: d("2030-06-16") },
    });
    await db.availability.create({
      data: { itemId: blockedFriday.id, startDate: d("2030-06-14"), endDate: d("2030-06-14") },
    });

    expect(await titlesFor(bob)).toStrictEqual(["Friday drill"]);
  });

  it("excludes items on an approved, picked-up or legacy overdue loan that day", async () => {
    await loanOn(await item(lena, alpha, "Approved drill"), "ACTIVE");
    await loanOn(await item(lena, alpha, "Picked-up drill"), "PICKED_UP");
    await loanOn(await item(lena, alpha, "Overdue drill"), "OVERDUE", "2030-06-10", "2030-06-15");

    expect(await titlesFor(bob)).toStrictEqual([]);
  });

  it("keeps items whose only loans that day are returned or cancelled", async () => {
    await loanOn(await item(lena, alpha, "Returned drill"), "RETURNED");
    await loanOn(await item(lena, alpha, "Cancelled drill"), "CANCELLED");

    expect(await titlesFor(bob)).toStrictEqual(["Cancelled drill", "Returned drill"]);
  });

  it("ignores availability when no dates are asked for", async () => {
    const blocked = await item(lena, alpha, "Blocked drill");
    await db.availability.create({ data: { itemId: blocked.id, startDate: d(SATURDAY), endDate: d(SATURDAY) } });

    expect(await titlesFor(bob, { ...hangShelvesOnSaturday(), range: null })).toStrictEqual(["Blocked drill"]);
  });

  it("excludes the borrower's own items", async () => {
    await item(bob, alpha, "Bob's drill");

    expect(await titlesFor(bob)).toStrictEqual([]);
  });

  it("excludes listings that aren't published", async () => {
    await item(lena, alpha, "Draft drill", { status: "DRAFT" });
    await item(lena, alpha, "Held drill", { status: "PENDING_REVIEW" });
    await item(lena, alpha, "Archived drill", { status: "ARCHIVED" });

    expect(await titlesFor(bob)).toStrictEqual([]);
  });

  it("never returns another community's items, even when asked for that community", async () => {
    await item(bea, beta, "Beta drill");

    expect(await titlesFor(bob)).toStrictEqual([]);
    expect(await titlesFor(bob, { ...hangShelvesOnSaturday(), communityId: beta.id })).toStrictEqual([]);
  });

  it("returns nothing to someone who isn't a member", async () => {
    await item(lena, alpha, "Cordless drill");

    expect(await titlesFor(eve)).toStrictEqual([]);
  });
});
