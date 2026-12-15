import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPrismaClient } from "../src/lib/prisma";

vi.mock("server-only", () => ({}));

import { createReport, decideReport } from "@/server/dal/reports";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

// US-8 (#21): one open report per reporter per listing, atomically. Runs only
// when TEST_DATABASE_URL is set. Never point it at Neon or any shared database.
// The concurrency here is real: parallel transactions against Postgres, with
// the unique Report.openKey deciding the race.

const RUN = `dup-${randomUUID().slice(0, 8)}`;
const REPORT = { reason: "WEAPON", note: null } as const;

describe.skipIf(!testDatabaseUrl)("duplicate open reports (test database)", () => {
  const db = testDatabaseUrl ? createPrismaClient(testDatabaseUrl) : null!;
  const getClient = () => db;

  type Ref = { id: string };
  let ann: Ref, mo: Ref, lee: Ref, rae: Ref;
  let alpha: Ref;
  let itemId: string;

  async function cleanUp() {
    await db.community.deleteMany({ where: { slug: { startsWith: RUN } } });
    await db.user.deleteMany({ where: { email: { startsWith: RUN } } });
  }

  async function createUser(name: string): Promise<Ref> {
    return db.user.create({ data: { email: `${RUN}-${name}@example.test`, name }, select: { id: true } });
  }

  const submit = (user: Ref) => createReport(user, { communityId: alpha.id, itemId, report: REPORT }, getClient);

  const openReports = (reporter: Ref) =>
    db.report.count({ where: { reporterId: reporter.id, itemId, status: "OPEN" } });

  beforeEach(async () => {
    await cleanUp();
    [ann, mo, lee, rae] = await Promise.all([createUser("ann"), createUser("mo"), createUser("lee"), createUser("rae")]);
    alpha = await db.community.create({ data: { name: `${RUN} Alpha`, slug: `${RUN}-alpha` }, select: { id: true } });
    await db.membership.createMany({
      data: [
        { userId: ann.id, communityId: alpha.id, role: "ADMIN" },
        { userId: mo.id, communityId: alpha.id, role: "MEMBER" },
        { userId: lee.id, communityId: alpha.id, role: "MEMBER" },
        { userId: rae.id, communityId: alpha.id, role: "MEMBER" },
      ],
    });
    const item = await db.item.create({
      data: {
        ownerId: mo.id,
        communityId: alpha.id,
        title: "Cordless drill",
        description: "A live listing.",
        category: "TOOLS",
        condition: "GOOD",
        status: "PUBLISHED",
        submittedAt: new Date("2026-12-05T08:00:00Z"),
      },
      select: { id: true },
    });
    itemId = item.id;
  });

  afterEach(cleanUp);
  afterAll(async () => {
    await db.$disconnect();
  });

  it("creates exactly one open report when the same member submits concurrently", async () => {
    const results = await Promise.all(Array.from({ length: 8 }, () => submit(lee)));

    expect(results.filter((r) => r === "created")).toHaveLength(1);
    expect(results.filter((r) => r === "already_reported")).toHaveLength(7);
    expect(await openReports(lee)).toBe(1);
  });

  it("still lets two different members each report the same listing", async () => {
    const results = await Promise.all([submit(lee), submit(rae)]);

    expect(results).toStrictEqual(["created", "created"]);
    expect(await openReports(lee)).toBe(1);
    expect(await openReports(rae)).toBe(1);
  });

  it("lets the member report again once an admin has closed their report", async () => {
    await submit(lee);
    const { id: reportId } = await db.report.findFirstOrThrow({ where: { reporterId: lee.id, itemId }, select: { id: true } });
    await decideReport(
      ann,
      { communityId: alpha.id, reportId, decision: { decision: "dismiss", reason: "NO_VIOLATION", note: null } },
      getClient,
    );

    await expect(submit(lee)).resolves.toBe("created");
    expect(await openReports(lee)).toBe(1);
  });
});
