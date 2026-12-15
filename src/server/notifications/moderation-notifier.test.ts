import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Prisma } from "@/generated/prisma/client";

vi.mock("server-only", () => ({}));

import { prismaModerationNotifier, type ModerationOutcomeEvent } from "./moderation-notifier";

// US-8 AC5 (#21): when an admin decides a report, the lender gets one in-app
// notification (#57, D16), written through the decision transaction's client.
// Real inserts and rollbacks are checked against Postgres in
// prisma/moderation-reports.test.ts.

const { create, createMany } = vi.hoisted(() => ({
  create: vi.fn(),
  createMany: vi.fn(),
}));

const fakeTx = { notification: { create, createMany } } as unknown as Prisma.TransactionClient;

const EVENT: ModerationOutcomeEvent = {
  recipientId: "owner-1",
  communityId: "community-1",
  itemId: "item-1",
  moderationDecisionId: "decision-1",
  outcome: "removed",
};

beforeEach(() => {
  create.mockReset();
  createMany.mockReset();
  create.mockResolvedValue({ id: "notification-1" });
});

describe("AC5: prismaModerationNotifier.decided", () => {
  it("writes exactly one LISTING_REMOVED notification to the owner when the outcome is removed", async () => {
    await prismaModerationNotifier.decided(fakeTx, EVENT);

    expect(create).toHaveBeenCalledTimes(1);
    expect(createMany).not.toHaveBeenCalled();
    expect(create.mock.calls[0]?.[0]).toStrictEqual({
      data: {
        userId: "owner-1",
        communityId: "community-1",
        type: "LISTING_REMOVED",
        itemId: "item-1",
        moderationDecisionId: "decision-1",
      },
    });
  });

  it("writes exactly one LISTING_REPORT_DISMISSED notification to the owner when the outcome is dismissed", async () => {
    await prismaModerationNotifier.decided(fakeTx, { ...EVENT, outcome: "dismissed" });

    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]?.[0]).toStrictEqual({
      data: {
        userId: "owner-1",
        communityId: "community-1",
        type: "LISTING_REPORT_DISMISSED",
        itemId: "item-1",
        moderationDecisionId: "decision-1",
      },
    });
  });

  it("writes only the known fields, whatever else the event carries (no reason, note or reporter copied in)", async () => {
    const tainted = {
      ...EVENT,
      email: "reporter@example.test",
      reporterId: "reporter-1",
      reason: "WEAPON",
      note: "secret note",
      userId: "attacker",
    };

    await prismaModerationNotifier.decided(fakeTx, tainted);

    expect(Object.keys(create.mock.calls[0]?.[0]?.data ?? {}).sort()).toStrictEqual([
      "communityId",
      "itemId",
      "moderationDecisionId",
      "type",
      "userId",
    ]);
    expect(create.mock.calls[0]?.[0]?.data?.userId).toBe("owner-1");
  });

  it("propagates a write failure so the decision rolls back", async () => {
    create.mockRejectedValue(new Error("insert failed"));

    await expect(prismaModerationNotifier.decided(fakeTx, EVENT)).rejects.toThrow("insert failed");
  });
});
