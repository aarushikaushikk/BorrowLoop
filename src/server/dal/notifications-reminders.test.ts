import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { ItemStatus, NotificationType } from "@/generated/prisma/enums";

vi.mock("server-only", () => ({}));

import { listNotifications } from "./notifications";

// US-6 AC2 (#12): the borrower's "due tomorrow" reminder on the
// notifications page, against a fake client. The real relation filters are
// checked against Postgres in prisma/loan-reminders.test.ts.

const { findMany } = vi.hoisted(() => ({ findMany: vi.fn() }));
const fakeDb = { notification: { findMany } } as unknown as Pick<PrismaClient, "notification">;
const getClient = () => fakeDb;

const USER = { id: "user-1" };
const CREATED = new Date("2030-06-11T08:00:00Z");
const COMMUNITY = { id: "community-1", name: "Dorm A" };
const END = new Date("2030-06-12T00:00:00Z");

/** A LOAN_DUE_TOMORROW row as the list query selects it. */
function reminderRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "notification-1",
    type: NotificationType.LOAN_DUE_TOMORROW,
    createdAt: CREATED,
    readAt: null,
    community: COMMUNITY,
    item: {
      id: "item-1",
      title: "Cordless drill",
      status: ItemStatus.PUBLISHED,
      reviewReason: null,
      reviewNote: null,
      owner: { name: "Lena" },
    },
    loan: { id: "loan-1", endDate: END },
    ...overrides,
  };
}

beforeEach(() => {
  findMany.mockReset();
  findMany.mockResolvedValue([]);
});

describe("listNotifications: due-tomorrow reminders", () => {
  it("selects the reminder's loan id and end date, and nothing else from it", async () => {
    await listNotifications(USER, getClient);

    expect(findMany.mock.calls[0]?.[0]?.select?.loan).toStrictEqual({ select: { id: true, endDate: true } });
  });

  it("maps a reminder to loan_due_tomorrow with the item's id and title and the loan's end date", async () => {
    findMany.mockResolvedValue([reminderRow()]);

    await expect(listNotifications(USER, getClient)).resolves.toStrictEqual([
      {
        id: "notification-1",
        kind: "loan_due_tomorrow",
        createdAt: CREATED,
        read: false,
        community: COMMUNITY,
        listing: { id: "item-1", title: "Cordless drill" },
        loan: { id: "loan-1", endDate: END },
      },
    ]);
  });

  it("marks a read reminder as read", async () => {
    findMany.mockResolvedValue([reminderRow({ readAt: new Date("2030-06-11T09:00:00Z") })]);

    const [notice] = await listNotifications(USER, getClient);

    expect(notice?.read).toBe(true);
  });

  it("skips a reminder whose loan is gone", async () => {
    findMany.mockResolvedValue([reminderRow({ loan: null })]);

    await expect(listNotifications(USER, getClient)).resolves.toStrictEqual([]);
  });
});
