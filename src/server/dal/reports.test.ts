import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import type { ModerationDecisionInput } from "@/lib/moderation/moderation";
import type { ModerationNotifier } from "@/server/notifications/moderation-notifier";

vi.mock("server-only", () => ({}));

import { createReport, decideReport, listOpenReports } from "./reports";

// US-8 (#21) AC1-AC4 against a fake client. The real relation filters, the
// one-decision-per-report race and the rollback are checked against Postgres
// in prisma/moderation-reports.test.ts.
//
// The fake answers every lookup style (findFirst / findUnique / ...) with the
// same row, so these tests pin behavior (what is scoped, written, notified),
// not which Prisma read method the module picks.

const m = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    reportFindMany: fn(),
    reportLookup: fn(),
    reportCount: fn(),
    reportCreate: fn(),
    reportUpdateMany: fn(),
    reportUpdate: fn(),
    itemLookup: fn(),
    itemUpdateMany: fn(),
    itemUpdate: fn(),
    decisionCreate: fn(),
    decisionCreateMany: fn(),
    decisionUpdate: fn(),
    decisionUpdateMany: fn(),
    decisionDelete: fn(),
    decisionDeleteMany: fn(),
    transaction: fn(),
    decided: fn(),
    state: { active: false, writesInTransaction: [] as boolean[], notifiedInTransaction: [] as boolean[] },
  };
});

const fakeDb = {
  report: {
    findMany: m.reportFindMany,
    findFirst: m.reportLookup,
    findUnique: m.reportLookup,
    findFirstOrThrow: m.reportLookup,
    findUniqueOrThrow: m.reportLookup,
    count: m.reportCount,
    create: m.reportCreate,
    updateMany: m.reportUpdateMany,
    update: m.reportUpdate,
  },
  item: {
    findFirst: m.itemLookup,
    findUnique: m.itemLookup,
    findFirstOrThrow: m.itemLookup,
    findUniqueOrThrow: m.itemLookup,
    updateMany: m.itemUpdateMany,
    update: m.itemUpdate,
  },
  moderationDecision: {
    create: m.decisionCreate,
    createMany: m.decisionCreateMany,
    update: m.decisionUpdate,
    updateMany: m.decisionUpdateMany,
    delete: m.decisionDelete,
    deleteMany: m.decisionDeleteMany,
  },
  $transaction: m.transaction,
} as unknown as Pick<PrismaClient, "report" | "item" | "moderationDecision" | "$transaction">;
const getClient = () => fakeDb;

const notifier: ModerationNotifier = { decided: m.decided };

const USER = { id: "user-1" };
const COMMUNITY_ID = "community-1";
const ITEM_ID = "item-1";
const REPORT_ID = "report-1";
const OWNER_ID = "owner-1";
const DECISION_ID = "decision-1";
const NOW = new Date("2026-12-12T10:00:00Z");

const ADMIN_SCOPE = { memberships: { some: { userId: USER.id, role: "ADMIN" } } };

beforeEach(() => {
  for (const [name, value] of Object.entries(m)) {
    if (name !== "state") (value as ReturnType<typeof vi.fn>).mockReset();
  }
  m.state.active = false;
  m.state.writesInTransaction = [];
  m.state.notifiedInTransaction = [];

  m.transaction.mockImplementation(async (run: (tx: typeof fakeDb) => Promise<unknown>) => {
    m.state.active = true;
    try {
      return await run(fakeDb);
    } finally {
      m.state.active = false;
    }
  });
});

// ---------------------------------------------------------------- createReport

describe("AC1: createReport", () => {
  const REPORT = { reason: "WEAPON", note: "Looks like a replica." } as const;

  /** The item lookup finds a matching published listing; no open report exists yet. */
  function itemFound({ alreadyReported = false } = {}) {
    m.itemLookup.mockResolvedValue({ id: ITEM_ID });
    m.reportLookup.mockResolvedValue(alreadyReported ? { id: "existing-report" } : null);
    m.reportCount.mockResolvedValue(alreadyReported ? 1 : 0);
    m.reportCreate.mockImplementation(async () => {
      m.state.writesInTransaction.push(m.state.active);
      return { id: REPORT_ID };
    });
  }

  function report(input: Record<string, unknown> = {}) {
    return createReport(
      USER,
      { communityId: COMMUNITY_ID, itemId: ITEM_ID, report: REPORT, ...input } as Parameters<typeof createReport>[1],
      getClient,
    );
  }

  it("scopes the item lookup to the id, the community, PUBLISHED, not the reporter's own listing, and a membership for the reporter", async () => {
    itemFound();

    await report();

    expect(m.itemLookup).toHaveBeenCalledTimes(1);
    expect(m.itemLookup.mock.calls[0]?.[0]?.where).toMatchObject({
      id: ITEM_ID,
      communityId: COMMUNITY_ID,
      status: "PUBLISHED",
      ownerId: { not: USER.id },
      community: { memberships: { some: { userId: USER.id } } },
    });
  });

  it("creates the report with the session user as reporter, the reason, details = note, and status OPEN", async () => {
    itemFound();

    await expect(report()).resolves.toBe("created");

    expect(m.reportCreate).toHaveBeenCalledTimes(1);
    const data = m.reportCreate.mock.calls[0]?.[0]?.data;
    expect(data).toMatchObject({
      reporterId: USER.id,
      itemId: ITEM_ID,
      reason: "WEAPON",
      details: "Looks like a replica.",
    });
    expect(data?.status ?? "OPEN").toBe("OPEN");
  });

  it("stores details null when there is no note", async () => {
    itemFound();

    await report({ report: { reason: "MISLEADING", note: null } });

    expect(m.reportCreate.mock.calls[0]?.[0]?.data).toMatchObject({ reason: "MISLEADING", details: null });
  });

  it("creates the report inside a transaction", async () => {
    itemFound();

    await report();

    expect(m.transaction).toHaveBeenCalledTimes(1);
    expect(m.state.writesInTransaction).toStrictEqual([true]);
  });

  it("returns 'not_found' and creates nothing when the item lookup matches nothing (other community, non-member, own listing, not published)", async () => {
    m.itemLookup.mockResolvedValue(null);

    await expect(report()).resolves.toBe("not_found");
    expect(m.reportCreate).not.toHaveBeenCalled();
  });

  it("returns 'already_reported' and creates nothing when the reporter already has an open report on the listing", async () => {
    itemFound({ alreadyReported: true });

    await expect(report()).resolves.toBe("already_reported");
    expect(m.reportCreate).not.toHaveBeenCalled();
  });

  it("looks for an existing report by the session user, on this item, that is still OPEN", async () => {
    itemFound();

    await report();

    const queries = [...m.reportLookup.mock.calls, ...m.reportCount.mock.calls];
    expect(queries.length).toBeGreaterThan(0);
    expect(queries[0]?.[0]?.where).toMatchObject({ reporterId: USER.id, itemId: ITEM_ID, status: "OPEN" });
  });

  it("creates the report with a per-reporter, per-listing open key, so the database allows only one open report", async () => {
    itemFound();

    await report();

    expect(m.reportCreate.mock.calls[0]?.[0]?.data?.openKey).toBe(`${USER.id}:${ITEM_ID}`);
  });

  it("returns 'already_reported' when a concurrent submit won the race (unique violation on insert)", async () => {
    itemFound();
    m.reportCreate.mockRejectedValue(Object.assign(new Error("Unique constraint failed"), { code: "P2002" }));

    await expect(report()).resolves.toBe("already_reported");
  });

  it("still surfaces other database errors", async () => {
    itemFound();
    m.reportCreate.mockRejectedValue(Object.assign(new Error("connection lost"), { code: "P1001" }));

    await expect(report()).rejects.toThrow("connection lost");
  });

  it("ignores a reporter or status passed in the input", async () => {
    itemFound();

    await report({ reporterId: "attacker-id", userId: "attacker-id", status: "ACTIONED" });

    const data = m.reportCreate.mock.calls[0]?.[0]?.data;
    expect(data?.reporterId).toBe(USER.id);
    expect(data?.status ?? "OPEN").toBe("OPEN");
  });
});

// -------------------------------------------------------------- listOpenReports

describe("AC2/AC6: listOpenReports", () => {
  const CREATED = new Date("2026-12-11T09:00:00Z");

  function row(overrides: Record<string, unknown> = {}) {
    return {
      id: REPORT_ID,
      reason: "WEAPON",
      details: "Looks like a replica.",
      createdAt: CREATED,
      item: {
        id: ITEM_ID,
        title: "Cordless drill",
        photos: [{ url: "https://res.cloudinary.com/demo/image/upload/v1/drill.png" }],
      },
      ...overrides,
    };
  }

  beforeEach(() => {
    m.reportFindMany.mockResolvedValue([]);
  });

  it("scopes to OPEN reports on listings in the community, for an ADMIN membership of the session user", async () => {
    await listOpenReports(USER, COMMUNITY_ID, getClient);

    expect(m.reportFindMany).toHaveBeenCalledTimes(1);
    expect(m.reportFindMany.mock.calls[0]?.[0]?.where).toMatchObject({
      status: "OPEN",
      item: { communityId: COMMUNITY_ID, community: ADMIN_SCOPE },
    });
  });

  it("orders oldest first, then by id", async () => {
    await listOpenReports(USER, COMMUNITY_ID, getClient);

    expect(m.reportFindMany.mock.calls[0]?.[0]?.orderBy).toStrictEqual([{ createdAt: "asc" }, { id: "asc" }]);
  });

  it("selects only the cover photo at position 0", async () => {
    await listOpenReports(USER, COMMUNITY_ID, getClient);

    expect(m.reportFindMany.mock.calls[0]?.[0]?.select?.item?.select?.photos).toStrictEqual({
      where: { position: 0 },
      take: 1,
      select: { url: true },
    });
  });

  it("never selects or filters on the reporter, or any email", async () => {
    await listOpenReports(USER, COMMUNITY_ID, getClient);

    const query = JSON.stringify(m.reportFindMany.mock.calls[0]?.[0]);
    expect(query).not.toMatch(/reporter/i);
    expect(query).not.toContain("email");
  });

  it("maps a row to an OpenReport, with details as the note", async () => {
    m.reportFindMany.mockResolvedValue([row()]);

    await expect(listOpenReports(USER, COMMUNITY_ID, getClient)).resolves.toStrictEqual([
      {
        id: REPORT_ID,
        reason: "WEAPON",
        note: "Looks like a replica.",
        createdAt: CREATED,
        listing: {
          id: ITEM_ID,
          title: "Cordless drill",
          photo: { url: "https://res.cloudinary.com/demo/image/upload/v1/drill.png" },
        },
      },
    ]);
  });

  it("gives note null when the report has no details, and photo null when the listing has no cover photo", async () => {
    m.reportFindMany.mockResolvedValue([row({ details: null, item: { id: ITEM_ID, title: "Cordless drill", photos: [] } })]);

    const [report] = await listOpenReports(USER, COMMUNITY_ID, getClient);

    expect(report?.note).toBeNull();
    expect(report?.listing.photo).toBeNull();
  });

  it("passes through nothing but the OpenReport fields, even if a row carries reporter data", async () => {
    m.reportFindMany.mockResolvedValue([
      row({ reporterId: "reporter-1", reporter: { email: "reporter@example.test", name: "Rae" } }),
    ]);

    const result = await listOpenReports(USER, COMMUNITY_ID, getClient);

    expect(JSON.stringify(result)).not.toMatch(/reporter|example\.test|Rae/);
  });

  it("returns [] when nothing matches (non-admins and other communities match nothing in the query)", async () => {
    await expect(listOpenReports(USER, COMMUNITY_ID, getClient)).resolves.toStrictEqual([]);
  });
});

// ------------------------------------------------------------------ decideReport

describe("AC3-AC5: decideReport", () => {
  const DISMISS: ModerationDecisionInput = { decision: "dismiss", reason: "NO_VIOLATION", note: "Fine as listed." };
  const REMOVE: ModerationDecisionInput = { decision: "remove", reason: "WEAPON", note: null };

  /** Rows the decision transaction recorded, whether created one by one or in bulk. */
  function recordedDecisions(): Record<string, unknown>[] {
    const single = m.decisionCreate.mock.calls.map((call) => call[0]?.data as Record<string, unknown>);
    const bulk = m.decisionCreateMany.mock.calls.flatMap((call) => {
      const data = call[0]?.data;
      return (Array.isArray(data) ? data : [data]) as Record<string, unknown>[];
    });
    return [...single, ...bulk];
  }

  function decide(decision: ModerationDecisionInput, extra: Record<string, unknown> = {}) {
    return decideReport(
      USER,
      { communityId: COMMUNITY_ID, reportId: REPORT_ID, decision, ...extra } as Parameters<typeof decideReport>[1],
      getClient,
      notifier,
    );
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);

    m.reportUpdateMany.mockImplementation(async () => {
      m.state.writesInTransaction.push(m.state.active);
      return { count: 1 };
    });
    // Whatever read the module uses to find the report's item and the item's owner.
    m.reportLookup.mockResolvedValue({
      id: REPORT_ID,
      itemId: ITEM_ID,
      item: { id: ITEM_ID, ownerId: OWNER_ID, communityId: COMMUNITY_ID },
    });
    m.itemLookup.mockResolvedValue({ id: ITEM_ID, ownerId: OWNER_ID });
    m.reportFindMany.mockResolvedValue([]);
    m.itemUpdateMany.mockResolvedValue({ count: 1 });
    m.decisionCreate.mockResolvedValue({ id: DECISION_ID });
    m.decisionCreateMany.mockResolvedValue({ count: 0 });
    m.decided.mockImplementation(async () => {
      m.state.notifiedInTransaction.push(m.state.active);
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("scopes the report update to the report id, OPEN, the community, and an ADMIN membership for the session user", async () => {
    await decide(DISMISS);

    expect(m.reportUpdateMany).toHaveBeenCalled();
    expect(m.reportUpdateMany.mock.calls[0]?.[0]?.where).toMatchObject({
      id: REPORT_ID,
      status: "OPEN",
      item: { communityId: COMMUNITY_ID, community: ADMIN_SCOPE },
    });
  });

  it("dismiss: closes the report as DISMISSED with resolvedAt now, inside a transaction", async () => {
    await expect(decide(DISMISS)).resolves.toBe("decided");

    expect(m.transaction).toHaveBeenCalledTimes(1);
    expect(m.reportUpdateMany.mock.calls[0]?.[0]?.data).toMatchObject({ status: "DISMISSED", resolvedAt: NOW });
    expect(m.state.writesInTransaction[0]).toBe(true);
  });

  it("clears the open key when a report is closed, so the reporter can report again later", async () => {
    m.reportFindMany.mockResolvedValue([{ id: "report-2" }]);

    await decide(REMOVE);

    for (const call of m.reportUpdateMany.mock.calls) {
      expect(call[0]?.data).toMatchObject({ openKey: null });
    }
  });

  it("dismiss: never changes the listing", async () => {
    await decide(DISMISS);

    expect(m.itemUpdateMany).not.toHaveBeenCalled();
    expect(m.itemUpdate).not.toHaveBeenCalled();
  });

  it("dismiss: records one decision row with the session admin, DISMISS, the reason and the note", async () => {
    await decide(DISMISS);

    expect(recordedDecisions()).toHaveLength(1);
    expect(recordedDecisions()[0]).toMatchObject({
      communityId: COMMUNITY_ID,
      itemId: ITEM_ID,
      reportId: REPORT_ID,
      adminId: USER.id,
      decision: "DISMISS",
      reason: "NO_VIOLATION",
      note: "Fine as listed.",
    });
  });

  it("remove: closes the report as ACTIONED with resolvedAt now", async () => {
    await expect(decide(REMOVE)).resolves.toBe("decided");

    expect(m.reportUpdateMany.mock.calls[0]?.[0]?.data).toMatchObject({ status: "ACTIONED", resolvedAt: NOW });
  });

  it("remove: archives the PUBLISHED listing in that community", async () => {
    await decide(REMOVE);

    expect(m.itemUpdateMany).toHaveBeenCalledTimes(1);
    expect(m.itemUpdateMany.mock.calls[0]?.[0]?.where).toMatchObject({
      id: ITEM_ID,
      communityId: COMMUNITY_ID,
      status: "PUBLISHED",
    });
    expect(m.itemUpdateMany.mock.calls[0]?.[0]?.data).toMatchObject({ status: "ARCHIVED" });
  });

  it("remove: leaves the initial-review audit fields on the item untouched", async () => {
    await decide(REMOVE);

    const data = m.itemUpdateMany.mock.calls[0]?.[0]?.data ?? {};
    expect(data).toMatchObject({ status: "ARCHIVED" });
    for (const field of ["reviewedById", "reviewedAt", "reviewReason", "reviewNote"]) {
      expect(data).not.toHaveProperty(field);
    }
  });

  it("remove: records one decision row with the session admin, REMOVE, the reason and a null note", async () => {
    await decide(REMOVE);

    expect(recordedDecisions()[0]).toMatchObject({
      reportId: REPORT_ID,
      adminId: USER.id,
      decision: "REMOVE",
      reason: "WEAPON",
      note: null,
    });
  });

  it("remove: closes other open reports on the same listing as ACTIONED, each with its own decision row", async () => {
    m.reportFindMany.mockResolvedValue([{ id: "report-2" }, { id: "report-3" }]);
    m.decisionCreate.mockImplementation(async (args: { data: { reportId: string } }) => ({
      id: `decision-for-${args.data.reportId}`,
    }));

    await decide(REMOVE);

    const rows = recordedDecisions();
    expect(rows.map((r) => r.reportId).sort()).toStrictEqual([REPORT_ID, "report-2", "report-3"]);
    for (const r of rows) {
      expect(r).toMatchObject({
        communityId: COMMUNITY_ID,
        itemId: ITEM_ID,
        adminId: USER.id,
        decision: "REMOVE",
        reason: "WEAPON",
        note: null,
      });
    }
    // The siblings are closed too (by id list, or as part of one update).
    const closedAsActioned = m.reportUpdateMany.mock.calls.filter(
      (call) => (call[0]?.data as { status?: string })?.status === "ACTIONED",
    );
    expect(closedAsActioned.length).toBeGreaterThanOrEqual(1);
  });

  it("returns 'not_found' and writes nothing else when the report update matches nothing", async () => {
    m.reportUpdateMany.mockResolvedValue({ count: 0 });

    await expect(decide(REMOVE)).resolves.toBe("not_found");

    expect(recordedDecisions()).toHaveLength(0);
    expect(m.itemUpdateMany).not.toHaveBeenCalled();
    expect(m.decided).not.toHaveBeenCalled();
  });

  it("notifies the owner read from the database exactly once, inside the transaction (removed)", async () => {
    await decide(REMOVE);

    expect(m.decided).toHaveBeenCalledTimes(1);
    expect(m.decided).toHaveBeenCalledWith(fakeDb, {
      recipientId: OWNER_ID,
      communityId: COMMUNITY_ID,
      itemId: ITEM_ID,
      moderationDecisionId: DECISION_ID,
      outcome: "removed",
    });
    expect(m.state.notifiedInTransaction).toStrictEqual([true]);
  });

  it("notifies the owner with outcome 'dismissed' on a dismissal", async () => {
    await decide(DISMISS);

    expect(m.decided).toHaveBeenCalledTimes(1);
    expect(m.decided.mock.calls[0]?.[1]).toStrictEqual({
      recipientId: OWNER_ID,
      communityId: COMMUNITY_ID,
      itemId: ITEM_ID,
      moderationDecisionId: DECISION_ID,
      outcome: "dismissed",
    });
  });

  it("notifies only once even when sibling reports are closed too", async () => {
    m.reportFindMany.mockResolvedValue([{ id: "report-2" }]);

    await decide(REMOVE);

    expect(m.decided).toHaveBeenCalledTimes(1);
  });

  it("takes the admin, item and recipient from the session and the database, not the input", async () => {
    await decide(DISMISS, { adminId: "attacker-id", userId: "attacker-id", itemId: "other-item", ownerId: "attacker-id" });

    expect(recordedDecisions()[0]).toMatchObject({ adminId: USER.id, itemId: ITEM_ID });
    expect(m.decided.mock.calls[0]?.[1]).toMatchObject({ recipientId: OWNER_ID, itemId: ITEM_ID });
  });

  it("propagates a notifier failure so the transaction rolls back", async () => {
    m.decided.mockRejectedValue(new Error("insert failed"));

    await expect(decide(REMOVE)).rejects.toThrow("insert failed");
  });

  it("remove: when the listing was already taken down, still records the decision but doesn't tell the lender 'removed' again", async () => {
    m.itemUpdateMany.mockResolvedValue({ count: 0 });

    await expect(decide(REMOVE)).resolves.toBe("decided");

    expect(recordedDecisions()).toHaveLength(1);
    expect(m.decided).not.toHaveBeenCalled();
  });

  it("never updates or deletes a moderation decision", async () => {
    m.reportFindMany.mockResolvedValue([{ id: "report-2" }]);

    await decide(REMOVE);
    await decide(DISMISS);

    expect(m.decisionUpdate).not.toHaveBeenCalled();
    expect(m.decisionUpdateMany).not.toHaveBeenCalled();
    expect(m.decisionDelete).not.toHaveBeenCalled();
    expect(m.decisionDeleteMany).not.toHaveBeenCalled();
  });
});

describe("AC4: the module exposes no way to edit a decision", () => {
  it("exports only createReport, listOpenReports and decideReport as functions", async () => {
    const mod = await import("./reports");
    const functions = Object.entries(mod)
      .filter(([, value]) => typeof value === "function")
      .map(([name]) => name)
      .sort();

    expect(functions).toStrictEqual(["createReport", "decideReport", "listOpenReports"]);
  });
});
