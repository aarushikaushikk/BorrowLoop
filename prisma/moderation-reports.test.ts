import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPrismaClient } from "../src/lib/prisma";
import type { ModerationDecisionInput, ReportInput } from "../src/lib/moderation/moderation";
import type { ModerationNotifier } from "../src/server/notifications/moderation-notifier";

vi.mock("server-only", () => ({}));

import { getCommunityWithListings } from "@/server/dal/listings";
import { createReport, decideReport, listOpenReports } from "@/server/dal/reports";
import { listNotifications } from "@/server/dal/notifications";
import { prismaModerationNotifier } from "@/server/notifications/moderation-notifier";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

// US-8 (#21) against a real Postgres. Runs only when TEST_DATABASE_URL is set.
// Never point it at Neon or any shared database. Everything here is real: the
// Prisma queries, the relation filters, the decision transaction and its
// rollback, and the race between two decisions on one report.

const RUN = `mod-${randomUUID().slice(0, 8)}`;

const LISTING = {
  description: "A live listing.",
  category: "TOOLS" as const,
  condition: "GOOD" as const,
};

const REPORT: ReportInput = { reason: "WEAPON", note: "Looks like a replica." };
const DISMISS: ModerationDecisionInput = { decision: "dismiss", reason: "NO_VIOLATION", note: "Fine as listed." };
const REMOVE: ModerationDecisionInput = { decision: "remove", reason: "WEAPON", note: "Confirmed replica." };

/** Writes the notification, then fails: the whole decision must roll back. */
const failingNotifier: ModerationNotifier = {
  async decided(tx, event) {
    await prismaModerationNotifier.decided(tx, event);
    throw new Error("notifier failed");
  },
};

describe.skipIf(!testDatabaseUrl)("community moderation (test database)", () => {
  const db = testDatabaseUrl ? createPrismaClient(testDatabaseUrl) : null!;
  const getClient = () => db;

  // Fixtures, recreated for every test:
  //   Alpha: ann (ADMIN), mo (MEMBER, owns listings), lee (MEMBER, reporter), rae (MEMBER, second reporter)
  //   Beta:  bea (ADMIN), ben (MEMBER)
  //   cat:   no membership anywhere
  type Ref = { id: string };
  let ann: Ref, mo: Ref, lee: Ref, rae: Ref, bea: Ref, ben: Ref, cat: Ref;
  let alpha: Ref, beta: Ref;

  async function cleanUp() {
    // Loans restrict deleting their item and users, so they go first. Deleting
    // the communities then cascades to items, photos, borrow requests,
    // decisions and notifications; reports go with their reporters.
    await db.loan.deleteMany({ where: { item: { community: { slug: { startsWith: RUN } } } } });
    await db.community.deleteMany({ where: { slug: { startsWith: RUN } } });
    await db.user.deleteMany({ where: { email: { startsWith: RUN } } });
  }

  /** Creates an item directly, bypassing the data layer under test. */
  async function createItem(
    owner: Ref,
    community: Ref,
    status: "DRAFT" | "PENDING_REVIEW" | "PUBLISHED" | "ARCHIVED" = "PUBLISHED",
    extra: { reviewedById?: string; reviewedAt?: Date } = {},
  ): Promise<string> {
    const item = await db.item.create({
      data: {
        ownerId: owner.id,
        communityId: community.id,
        title: "Cordless drill",
        ...LISTING,
        status,
        submittedAt: new Date("2026-12-05T08:00:00Z"),
        photos: {
          create: {
            url: "https://res.cloudinary.com/demo/image/upload/v1/borrowloop/test/drill.png",
            publicId: `borrowloop/test/${RUN}-${randomUUID().slice(0, 8)}`,
            width: 1,
            height: 1,
            position: 0,
          },
        },
        ...extra,
      },
      select: { id: true },
    });
    return item.id;
  }

  async function readItem(id: string) {
    return db.item.findUniqueOrThrow({
      where: { id },
      select: { status: true, reviewedById: true, reviewedAt: true, reviewReason: true, reviewNote: true },
    });
  }

  /** The id of the OPEN report a reporter filed on an item. */
  async function openReportId(reporter: Ref, itemId: string): Promise<string> {
    const found = await db.report.findFirstOrThrow({
      where: { reporterId: reporter.id, itemId },
      select: { id: true },
    });
    return found.id;
  }

  /** A published listing owned by mo in Alpha with one open report from lee. */
  async function reportedListing(): Promise<{ itemId: string; reportId: string }> {
    const itemId = await createItem(mo, alpha);
    await expect(createReport(lee, { communityId: alpha.id, itemId, report: REPORT }, getClient)).resolves.toBe("created");
    return { itemId, reportId: await openReportId(lee, itemId) };
  }

  function decide(user: Ref, reportId: string, decision: ModerationDecisionInput, communityId = alpha.id) {
    return decideReport(user, { communityId, reportId, decision }, getClient, prismaModerationNotifier);
  }

  beforeEach(async () => {
    await cleanUp();

    [ann, mo, lee, rae, bea, ben, cat] = await Promise.all(
      ["ann", "mo", "lee", "rae", "bea", "ben", "cat"].map((name) =>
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
        { userId: rae.id, communityId: alpha.id, role: "MEMBER" },
        { userId: bea.id, communityId: beta.id, role: "ADMIN" },
        { userId: ben.id, communityId: beta.id, role: "MEMBER" },
      ],
    });
  });

  // afterEach runs even when an assertion fails, so no test leaves rows behind.
  afterEach(cleanUp);
  afterAll(async () => {
    await cleanUp();
    await db.$disconnect();
  });

  describe("AC1: reporting a listing", () => {
    it("lets a member report a live listing in their community, stored OPEN with the reason, note and session reporter", async () => {
      const itemId = await createItem(mo, alpha);

      await expect(createReport(lee, { communityId: alpha.id, itemId, report: REPORT }, getClient)).resolves.toBe("created");

      const stored = await db.report.findMany({ where: { itemId } });
      expect(stored).toHaveLength(1);
      expect(stored[0]).toMatchObject({
        reporterId: lee.id,
        reason: "WEAPON",
        details: "Looks like a replica.",
        status: "OPEN",
      });
    });

    it("stores details null for a report without a note", async () => {
      const itemId = await createItem(mo, alpha);

      await createReport(lee, { communityId: alpha.id, itemId, report: { reason: "MISLEADING", note: null } }, getClient);

      await expect(db.report.findFirstOrThrow({ where: { itemId } })).resolves.toMatchObject({ details: null });
    });

    it("returns 'not_found' for a non-member of any community, and creates nothing", async () => {
      const itemId = await createItem(mo, alpha);

      await expect(createReport(cat, { communityId: alpha.id, itemId, report: REPORT }, getClient)).resolves.toBe("not_found");
      await expect(db.report.count({ where: { itemId } })).resolves.toBe(0);
    });

    it("returns 'not_found' for a member of another community, even when naming their own community", async () => {
      const itemId = await createItem(mo, alpha);

      await expect(createReport(ben, { communityId: alpha.id, itemId, report: REPORT }, getClient)).resolves.toBe("not_found");
      await expect(createReport(ben, { communityId: beta.id, itemId, report: REPORT }, getClient)).resolves.toBe("not_found");
      await expect(db.report.count({ where: { itemId } })).resolves.toBe(0);
    });

    it("returns 'not_found' when the reporter owns the listing", async () => {
      const itemId = await createItem(mo, alpha);

      await expect(createReport(mo, { communityId: alpha.id, itemId, report: REPORT }, getClient)).resolves.toBe("not_found");
      await expect(db.report.count({ where: { itemId } })).resolves.toBe(0);
    });

    it.each(["DRAFT", "PENDING_REVIEW", "ARCHIVED"] as const)("returns 'not_found' for a %s listing", async (status) => {
      const itemId = await createItem(mo, alpha, status);

      await expect(createReport(lee, { communityId: alpha.id, itemId, report: REPORT }, getClient)).resolves.toBe("not_found");
      await expect(db.report.count({ where: { itemId } })).resolves.toBe(0);
    });

    it("returns 'already_reported' for a second open report by the same member on the same listing, creating nothing new", async () => {
      const itemId = await createItem(mo, alpha);
      await createReport(lee, { communityId: alpha.id, itemId, report: REPORT }, getClient);

      await expect(
        createReport(lee, { communityId: alpha.id, itemId, report: { reason: "DRUGS", note: null } }, getClient),
      ).resolves.toBe("already_reported");
      await expect(db.report.count({ where: { itemId } })).resolves.toBe(1);
    });

    it("lets two different members each report the same listing", async () => {
      const itemId = await createItem(mo, alpha);

      await expect(createReport(lee, { communityId: alpha.id, itemId, report: REPORT }, getClient)).resolves.toBe("created");
      await expect(createReport(rae, { communityId: alpha.id, itemId, report: REPORT }, getClient)).resolves.toBe("created");
      await expect(db.report.count({ where: { itemId } })).resolves.toBe(2);
    });
  });

  describe("AC2/AC6: the admin queue", () => {
    it("shows the community's admin its open reports with listing, reason, note, time and cover photo, oldest first", async () => {
      const newer = await createItem(mo, alpha);
      const older = await createItem(mo, alpha);
      await db.report.create({
        data: { reporterId: lee.id, itemId: newer, reason: "DRUGS", details: null, createdAt: new Date("2026-12-11T12:00:00Z") },
      });
      await db.report.create({
        data: { reporterId: rae.id, itemId: older, reason: "WEAPON", details: "Replica.", createdAt: new Date("2026-12-10T09:00:00Z") },
      });

      const queue = await listOpenReports(ann, alpha.id, getClient);

      expect(queue.map((r) => r.listing.id)).toStrictEqual([older, newer]);
      expect(queue[0]).toMatchObject({
        reason: "WEAPON",
        note: "Replica.",
        createdAt: new Date("2026-12-10T09:00:00Z"),
        listing: { id: older, title: "Cordless drill", photo: { url: expect.stringContaining("res.cloudinary.com") } },
      });
      expect(queue[1]?.note).toBeNull();
    });

    it("never contains the reporter's email, name or id", async () => {
      await reportedListing();

      const queue = await listOpenReports(ann, alpha.id, getClient);

      expect(queue).toHaveLength(1);
      const serialized = JSON.stringify(queue);
      expect(serialized).not.toContain("@example.test");
      expect(serialized).not.toContain(lee.id);
      expect(serialized).not.toContain("lee");
    });

    it("lists only OPEN reports", async () => {
      const { reportId } = await reportedListing();
      await decide(ann, reportId, DISMISS);

      await expect(listOpenReports(ann, alpha.id, getClient)).resolves.toStrictEqual([]);
    });

    it("is scoped per community: another community's admin sees none of Alpha's reports, and Alpha's admin sees none of Beta's", async () => {
      await reportedListing();
      const betaItem = await createItem(ben, beta);
      await db.report.create({ data: { reporterId: bea.id, itemId: betaItem, reason: "DRUGS" } });

      await expect(listOpenReports(bea, alpha.id, getClient)).resolves.toStrictEqual([]);
      const alphaQueue = await listOpenReports(ann, alpha.id, getClient);
      expect(alphaQueue).toHaveLength(1);
      expect(alphaQueue.map((r) => r.listing.id)).not.toContain(betaItem);
      await expect(listOpenReports(ann, beta.id, getClient)).resolves.toStrictEqual([]);
    });

    it("returns [] for a member who isn't an admin, and for a non-member", async () => {
      await reportedListing();

      await expect(listOpenReports(lee, alpha.id, getClient)).resolves.toStrictEqual([]);
      await expect(listOpenReports(mo, alpha.id, getClient)).resolves.toStrictEqual([]);
      await expect(listOpenReports(cat, alpha.id, getClient)).resolves.toStrictEqual([]);
    });

    it("returns [] for an admin who was demoted", async () => {
      await reportedListing();
      await db.membership.update({
        where: { userId_communityId: { userId: ann.id, communityId: alpha.id } },
        data: { role: "MEMBER" },
      });

      await expect(listOpenReports(ann, alpha.id, getClient)).resolves.toStrictEqual([]);
    });
  });

  describe("AC3/AC4: dismissing a report", () => {
    it("keeps the listing live, closes the report as DISMISSED with resolvedAt, and records one decision row", async () => {
      const { itemId, reportId } = await reportedListing();
      const before = await readItem(itemId);

      await expect(decide(ann, reportId, DISMISS)).resolves.toBe("decided");

      await expect(readItem(itemId)).resolves.toStrictEqual({ ...before, status: "PUBLISHED" });
      const report = await db.report.findUniqueOrThrow({ where: { id: reportId } });
      expect(report.status).toBe("DISMISSED");
      expect(report.resolvedAt).toBeInstanceOf(Date);
      const decisions = await db.moderationDecision.findMany({ where: { reportId } });
      expect(decisions).toHaveLength(1);
      expect(decisions[0]).toMatchObject({
        communityId: alpha.id,
        itemId,
        adminId: ann.id,
        decision: "DISMISS",
        reason: "NO_VIOLATION",
        note: "Fine as listed.",
      });
      expect(decisions[0]?.createdAt).toBeInstanceOf(Date);
    });

    it("keeps the dismissed listing visible to members", async () => {
      const { itemId, reportId } = await reportedListing();
      await decide(ann, reportId, DISMISS);

      const community = await getCommunityWithListings(lee, alpha.id, getClient);

      expect(community?.listings.map((l) => l.id)).toContain(itemId);
    });
  });

  describe("AC3/AC4: removing a listing", () => {
    it("archives the listing, closes the report as ACTIONED, and records the decision with the admin, reason, note and time", async () => {
      const { itemId, reportId } = await reportedListing();

      await expect(decide(ann, reportId, REMOVE)).resolves.toBe("decided");

      expect((await readItem(itemId)).status).toBe("ARCHIVED");
      const report = await db.report.findUniqueOrThrow({ where: { id: reportId } });
      expect(report.status).toBe("ACTIONED");
      expect(report.resolvedAt).toBeInstanceOf(Date);
      await expect(db.moderationDecision.findMany({ where: { reportId } })).resolves.toMatchObject([
        { communityId: alpha.id, itemId, adminId: ann.id, decision: "REMOVE", reason: "WEAPON", note: "Confirmed replica." },
      ]);
    });

    it("hides the removed listing from ordinary members", async () => {
      const { itemId, reportId } = await reportedListing();
      await decide(ann, reportId, REMOVE);

      for (const member of [lee, mo]) {
        const community = await getCommunityWithListings(member, alpha.id, getClient);
        expect(community?.listings.map((l) => l.id)).not.toContain(itemId);
      }
    });

    it("leaves the item's initial-review audit fields untouched", async () => {
      const itemId = await createItem(mo, alpha, "PUBLISHED", {
        reviewedById: ann.id,
        reviewedAt: new Date("2026-12-06T10:00:00Z"),
      });
      await createReport(lee, { communityId: alpha.id, itemId, report: REPORT }, getClient);
      const reportId = await openReportId(lee, itemId);
      const before = await readItem(itemId);

      await decide(ann, reportId, REMOVE);

      await expect(readItem(itemId)).resolves.toStrictEqual({ ...before, status: "ARCHIVED" });
      const after = await readItem(itemId);
      expect(after.reviewedById).toBe(ann.id);
      expect(after.reviewReason).toBeNull();
      expect(after.reviewNote).toBeNull();
    });

    it("closes other open reports on the same listing as ACTIONED, each with its own decision row", async () => {
      const { itemId, reportId } = await reportedListing();
      await createReport(rae, { communityId: alpha.id, itemId, report: { reason: "DRUGS", note: null } }, getClient);
      const siblingId = await openReportId(rae, itemId);
      const otherItem = await createItem(mo, alpha);
      await createReport(rae, { communityId: alpha.id, itemId: otherItem, report: REPORT }, getClient);
      const unrelatedId = await openReportId(rae, otherItem);

      await decide(ann, reportId, REMOVE);

      for (const id of [reportId, siblingId]) {
        await expect(db.report.findUniqueOrThrow({ where: { id } })).resolves.toMatchObject({ status: "ACTIONED" });
        await expect(db.moderationDecision.findMany({ where: { reportId: id } })).resolves.toMatchObject([
          { adminId: ann.id, decision: "REMOVE", reason: "WEAPON", note: "Confirmed replica.", itemId },
        ]);
      }
      // A report on a different listing is untouched.
      await expect(db.report.findUniqueOrThrow({ where: { id: unrelatedId } })).resolves.toMatchObject({ status: "OPEN" });
      await expect(db.moderationDecision.count({ where: { reportId: unrelatedId } })).resolves.toBe(0);
    });

    it("keeps the listing's existing borrow requests and loans", async () => {
      const { itemId, reportId } = await reportedListing();
      const request = await db.borrowRequest.create({
        data: {
          itemId,
          borrowerId: lee.id,
          startDate: new Date("2030-06-09"),
          endDate: new Date("2030-06-12"),
          status: "APPROVED",
        },
        select: { id: true },
      });
      const loan = await db.loan.create({
        data: {
          requestId: request.id,
          itemId,
          borrowerId: lee.id,
          lenderId: mo.id,
          startDate: new Date("2030-06-09"),
          endDate: new Date("2030-06-12"),
          status: "ACTIVE",
        },
        select: { id: true },
      });

      await decide(ann, reportId, REMOVE);

      await expect(db.borrowRequest.findUniqueOrThrow({ where: { id: request.id } })).resolves.toMatchObject({
        status: "APPROVED",
      });
      await expect(db.loan.findUniqueOrThrow({ where: { id: loan.id } })).resolves.toMatchObject({ status: "ACTIVE" });
    });
  });

  describe("AC6: only the community's admins can decide", () => {
    it.each([
      ["a member who isn't an admin", () => lee, () => alpha.id],
      ["the listing's owner, a non-admin member", () => mo, () => alpha.id],
      ["an admin of another community naming Alpha", () => bea, () => alpha.id],
      ["an admin of another community naming their own community", () => bea, () => beta.id],
      ["a non-member", () => cat, () => alpha.id],
    ])("returns 'not_found' for %s, changing nothing", async (_label, who, communityId) => {
      const { itemId, reportId } = await reportedListing();
      const before = await readItem(itemId);

      await expect(decide(who(), reportId, REMOVE, communityId())).resolves.toBe("not_found");

      await expect(readItem(itemId)).resolves.toStrictEqual(before);
      await expect(db.report.findUniqueOrThrow({ where: { id: reportId } })).resolves.toMatchObject({
        status: "OPEN",
        resolvedAt: null,
      });
      await expect(db.moderationDecision.count({ where: { reportId } })).resolves.toBe(0);
      await expect(db.notification.count({ where: { itemId } })).resolves.toBe(0);
    });

    it("returns 'not_found' for an admin demoted after loading the queue", async () => {
      const { reportId } = await reportedListing();
      await expect(listOpenReports(ann, alpha.id, getClient)).resolves.toHaveLength(1);
      await db.membership.update({
        where: { userId_communityId: { userId: ann.id, communityId: alpha.id } },
        data: { role: "MEMBER" },
      });

      await expect(decide(ann, reportId, DISMISS)).resolves.toBe("not_found");
      await expect(db.moderationDecision.count({ where: { reportId } })).resolves.toBe(0);
    });
  });

  describe("AC3/AC4: decisions are final", () => {
    it("returns 'not_found' for a second decision on the same report, and keeps exactly one decision row", async () => {
      const { itemId, reportId } = await reportedListing();
      await decide(ann, reportId, DISMISS);

      await expect(decide(ann, reportId, REMOVE)).resolves.toBe("not_found");

      expect((await readItem(itemId)).status).toBe("PUBLISHED");
      await expect(db.moderationDecision.findMany({ where: { reportId } })).resolves.toMatchObject([{ decision: "DISMISS" }]);
      await expect(db.notification.count({ where: { itemId } })).resolves.toBe(1);
    });

    it("lets exactly one of two concurrent decisions win", async () => {
      const { itemId, reportId } = await reportedListing();

      const results = await Promise.all([decide(ann, reportId, DISMISS), decide(ann, reportId, REMOVE)]);

      expect([...results].sort()).toStrictEqual(["decided", "not_found"]);
      await expect(db.moderationDecision.count({ where: { reportId } })).resolves.toBe(1);
      await expect(db.notification.count({ where: { itemId } })).resolves.toBe(1);
      // The item's final state matches the one decision that won.
      const decision = await db.moderationDecision.findFirstOrThrow({ where: { reportId } });
      expect((await readItem(itemId)).status).toBe(decision.decision === "REMOVE" ? "ARCHIVED" : "PUBLISHED");
    });

    it("lets exactly one of several concurrent decisions on the same report win", async () => {
      const { reportId } = await reportedListing();

      const results = await Promise.all([
        decide(ann, reportId, DISMISS),
        decide(ann, reportId, DISMISS),
        decide(ann, reportId, REMOVE),
        decide(ann, reportId, REMOVE),
      ]);

      expect(results.filter((r) => r === "decided")).toHaveLength(1);
      await expect(db.moderationDecision.count({ where: { reportId } })).resolves.toBe(1);
    });
  });

  describe("AC5: the lender is notified in the same transaction", () => {
    it("notifies the owner with LISTING_REMOVED, joined with the decision's reason and note", async () => {
      const { itemId, reportId } = await reportedListing();

      await decide(ann, reportId, REMOVE);

      const rows = await db.notification.findMany({ where: { itemId } });
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ userId: mo.id, communityId: alpha.id, type: "LISTING_REMOVED" });
      const decision = await db.moderationDecision.findFirstOrThrow({ where: { reportId } });
      expect(rows[0]?.moderationDecisionId).toBe(decision.id);

      const [view] = await listNotifications(mo, getClient);
      expect(view).toMatchObject({
        kind: "listing_removed",
        listing: { id: itemId, title: "Cordless drill" },
        decision: { reason: "WEAPON", note: "Confirmed replica." },
      });
    });

    it("notifies the owner with LISTING_REPORT_DISMISSED when the report is dismissed", async () => {
      const { itemId, reportId } = await reportedListing();

      await decide(ann, reportId, DISMISS);

      const rows = await db.notification.findMany({ where: { itemId } });
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ userId: mo.id, communityId: alpha.id, type: "LISTING_REPORT_DISMISSED" });

      const [view] = await listNotifications(mo, getClient);
      expect(view).toMatchObject({
        kind: "listing_report_dismissed",
        listing: { id: itemId },
        decision: { reason: "NO_VIOLATION", note: "Fine as listed." },
      });
    });

    it("never tells the owner who reported, and never notifies the reporter or the admin", async () => {
      const { itemId, reportId } = await reportedListing();
      await decide(ann, reportId, REMOVE);

      const views = await listNotifications(mo, getClient);

      expect(JSON.stringify(views)).not.toMatch(/@example\.test|\blee\b/);
      await expect(db.notification.count({ where: { itemId, userId: { in: [lee.id, ann.id] } } })).resolves.toBe(0);
    });

    it("notifies the owner only once when sibling reports are closed by one removal", async () => {
      const { itemId, reportId } = await reportedListing();
      await createReport(rae, { communityId: alpha.id, itemId, report: { reason: "DRUGS", note: null } }, getClient);

      await decide(ann, reportId, REMOVE);

      await expect(db.notification.count({ where: { itemId } })).resolves.toBe(1);
    });

    it("rolls everything back when the notifier fails: report still OPEN, item PUBLISHED, no decision rows, no notification", async () => {
      const { itemId, reportId } = await reportedListing();
      const before = await readItem(itemId);

      await expect(
        decideReport(ann, { communityId: alpha.id, reportId, decision: REMOVE }, getClient, failingNotifier),
      ).rejects.toThrow("notifier failed");

      await expect(readItem(itemId)).resolves.toStrictEqual(before);
      await expect(db.report.findUniqueOrThrow({ where: { id: reportId } })).resolves.toMatchObject({
        status: "OPEN",
        resolvedAt: null,
      });
      await expect(db.moderationDecision.count({ where: { itemId } })).resolves.toBe(0);
      await expect(db.notification.count({ where: { itemId } })).resolves.toBe(0);
    });

    it("rolls a dismissal back the same way when the notifier fails", async () => {
      const { itemId, reportId } = await reportedListing();

      await expect(
        decideReport(ann, { communityId: alpha.id, reportId, decision: DISMISS }, getClient, failingNotifier),
      ).rejects.toThrow("notifier failed");

      await expect(db.report.findUniqueOrThrow({ where: { id: reportId } })).resolves.toMatchObject({ status: "OPEN" });
      await expect(db.moderationDecision.count({ where: { itemId } })).resolves.toBe(0);
      await expect(db.notification.count({ where: { itemId } })).resolves.toBe(0);
    });

    it("can decide the same report again after a rolled-back attempt", async () => {
      const { reportId } = await reportedListing();
      await expect(
        decideReport(ann, { communityId: alpha.id, reportId, decision: REMOVE }, getClient, failingNotifier),
      ).rejects.toThrow("notifier failed");

      await expect(decide(ann, reportId, REMOVE)).resolves.toBe("decided");
    });
  });
});
