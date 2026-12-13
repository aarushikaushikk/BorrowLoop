import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { ItemStatus, NotificationType } from "@/generated/prisma/enums";

vi.mock("server-only", () => ({}));

import { listNotifications } from "./notifications";

// US-8 AC5 (#21): the lender's view of a moderation decision on their listing,
// against a fake client. Same pattern as notifications.test.ts; the real
// relation filters are checked in prisma/moderation-reports.test.ts.

const { findMany } = vi.hoisted(() => ({ findMany: vi.fn() }));

const fakeDb = { notification: { findMany } } as unknown as Pick<PrismaClient, "notification">;
const getClient = () => fakeDb;

const USER = { id: "owner-1" };
const CREATED = new Date("2026-12-12T09:00:00Z");
const COMMUNITY = { id: "community-1", name: "Dorm A" };

/** A moderation notification row as the list query selects it. */
function row(overrides: Record<string, unknown> = {}) {
  return {
    id: "notification-1",
    type: NotificationType.LISTING_REMOVED,
    createdAt: CREATED,
    readAt: null,
    community: COMMUNITY,
    item: {
      id: "item-1",
      title: "Cordless drill",
      status: ItemStatus.ARCHIVED,
      reviewReason: null,
      reviewNote: null,
      owner: { name: "Sam" },
    },
    borrowRequest: null,
    loan: null,
    moderationDecision: { reason: "WEAPON", note: "Looks like a replica." },
    ...overrides,
  };
}

beforeEach(() => {
  findMany.mockReset();
  findMany.mockResolvedValue([]);
});

describe("AC5: listNotifications query", () => {
  it("selects the moderation decision's reason and note, and nothing else from it", async () => {
    await listNotifications(USER, getClient);

    expect(findMany.mock.calls[0]?.[0]?.select?.moderationDecision).toStrictEqual({
      select: { reason: true, note: true },
    });
  });

  it("never selects an email or any reporter data", async () => {
    await listNotifications(USER, getClient);

    const query = JSON.stringify(findMany.mock.calls[0]?.[0]);
    expect(query).not.toContain("email");
    expect(query).not.toMatch(/reporter/i);
  });
});

describe("AC5: listNotifications results", () => {
  it("maps a removal to listing_removed with the listing's id and title and the admin's reason and note", async () => {
    findMany.mockResolvedValue([row()]);

    await expect(listNotifications(USER, getClient)).resolves.toStrictEqual([
      {
        id: "notification-1",
        kind: "listing_removed",
        createdAt: CREATED,
        read: false,
        community: COMMUNITY,
        listing: { id: "item-1", title: "Cordless drill" },
        decision: { reason: "WEAPON", note: "Looks like a replica." },
      },
    ]);
  });

  it("maps a dismissed report to listing_report_dismissed with the dismiss reason and a null note", async () => {
    findMany.mockResolvedValue([
      row({
        type: NotificationType.LISTING_REPORT_DISMISSED,
        moderationDecision: { reason: "NO_VIOLATION", note: null },
      }),
    ]);

    await expect(listNotifications(USER, getClient)).resolves.toStrictEqual([
      {
        id: "notification-1",
        kind: "listing_report_dismissed",
        createdAt: CREATED,
        read: false,
        community: COMMUNITY,
        listing: { id: "item-1", title: "Cordless drill" },
        decision: { reason: "NO_VIOLATION", note: null },
      },
    ]);
  });

  it("takes the reason and note from the moderation decision, not from the item's initial-review fields", async () => {
    findMany.mockResolvedValue([
      row({
        item: {
          id: "item-1",
          title: "Cordless drill",
          status: ItemStatus.ARCHIVED,
          reviewReason: "PHOTO_UNCLEAR",
          reviewNote: "Old review note.",
          owner: { name: "Sam" },
        },
      }),
    ]);

    const [notice] = await listNotifications(USER, getClient);

    expect(notice?.kind === "listing_removed" ? notice.decision : "wrong kind").toStrictEqual({
      reason: "WEAPON",
      note: "Looks like a replica.",
    });
  });

  it("marks a moderation notification read when it has a readAt", async () => {
    findMany.mockResolvedValue([row({ readAt: new Date("2026-12-12T10:00:00Z") })]);

    const [notice] = await listNotifications(USER, getClient);

    expect(notice?.read).toBe(true);
  });

  it.each([NotificationType.LISTING_REMOVED, NotificationType.LISTING_REPORT_DISMISSED])(
    "skips a %s notification whose listing is gone",
    async (type) => {
      findMany.mockResolvedValue([row({ type, item: null })]);

      await expect(listNotifications(USER, getClient)).resolves.toStrictEqual([]);
    },
  );

  it.each([NotificationType.LISTING_REMOVED, NotificationType.LISTING_REPORT_DISMISSED])(
    "skips a %s notification whose moderation decision is gone",
    async (type) => {
      findMany.mockResolvedValue([row({ type, moderationDecision: null })]);

      await expect(listNotifications(USER, getClient)).resolves.toStrictEqual([]);
    },
  );

  it("keeps the query's order and skips only the broken moderation rows", async () => {
    findMany.mockResolvedValue([
      row({ id: "notification-3" }),
      row({ id: "notification-2", moderationDecision: null }),
      row({ id: "notification-1", type: NotificationType.LISTING_REPORT_DISMISSED }),
    ]);

    const notices = await listNotifications(USER, getClient);

    expect(notices.map((n) => n.id)).toStrictEqual(["notification-3", "notification-1"]);
  });

  it("exposes no email, reporter or lender-name data in a moderation view", async () => {
    findMany.mockResolvedValue([row()]);

    const notices = await listNotifications(USER, getClient);

    expect(JSON.stringify(notices)).not.toMatch(/email|reporter|Sam/i);
  });
});
