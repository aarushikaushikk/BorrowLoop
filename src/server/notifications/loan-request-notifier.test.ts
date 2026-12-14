import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Prisma } from "@/generated/prisma/client";

vi.mock("server-only", () => ({}));

import { prismaLoanRequestNotifier, type LoanRequestDeclinedEvent } from "./loan-request-notifier";

// US-5 AC3 (#11): when a lender declines, the borrower gets one in-app
// notification (#57, D16), written through the decline transaction's client.
// Real inserts and rollbacks are checked against Postgres in
// prisma/loan-requests.test.ts.

const { create, createMany } = vi.hoisted(() => ({
  create: vi.fn(),
  createMany: vi.fn(),
}));

// Stand-in for the one delegate the notifier uses (same cast pattern as notifier.test.ts).
const fakeTx = { notification: { create, createMany } } as unknown as Prisma.TransactionClient;

const EVENT: LoanRequestDeclinedEvent = {
  recipientId: "borrower-1",
  communityId: "community-1",
  requestId: "request-1",
  itemId: "item-1",
};

beforeEach(() => {
  create.mockReset();
  createMany.mockReset();
  create.mockResolvedValue({ id: "notification-1" });
});

describe("prismaLoanRequestNotifier.requestDeclined", () => {
  it("writes exactly one LOAN_REQUEST_DECLINED notification to the borrower, pointing at the request and item", async () => {
    await prismaLoanRequestNotifier.requestDeclined(fakeTx, EVENT);

    expect(create).toHaveBeenCalledTimes(1);
    expect(createMany).not.toHaveBeenCalled();
    expect(create.mock.calls[0]?.[0]).toStrictEqual({
      data: {
        userId: "borrower-1",
        communityId: "community-1",
        type: "LOAN_REQUEST_DECLINED",
        itemId: "item-1",
        borrowRequestId: "request-1",
      },
    });
  });

  it("writes only the known fields, whatever else the event carries", async () => {
    const tainted = { ...EVENT, email: "bob@example.test", message: "hi", userId: "attacker" };

    await prismaLoanRequestNotifier.requestDeclined(fakeTx, tainted);

    expect(Object.keys(create.mock.calls[0]?.[0]?.data ?? {}).sort()).toEqual([
      "borrowRequestId",
      "communityId",
      "itemId",
      "type",
      "userId",
    ]);
    expect(create.mock.calls[0]?.[0]?.data?.userId).toBe("borrower-1");
  });

  it("propagates a write failure so the decline rolls back", async () => {
    create.mockRejectedValue(new Error("insert failed"));

    await expect(prismaLoanRequestNotifier.requestDeclined(fakeTx, EVENT)).rejects.toThrow("insert failed");
  });
});
