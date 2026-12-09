import { describe, expect, it, vi } from "vitest";
import type { DayRange } from "@/server/domain/booking";

vi.mock("server-only", () => ({}));
// No database in this file: the default client must never be requested.
vi.mock("@/server/db/client", () => ({
  getDb: () => {
    throw new Error("getDb must not be called in unit tests");
  },
}));

import { createLoanRequest, type LoanRequestDb } from "@/server/dal/loan-requests";

const USER = { id: "borrower-user-id" };
const COMMUNITY_ID = "clx0community0001";
const ITEM_ID = "clx0item000000001";

function day(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

describe("createLoanRequest range validation (before any database access)", () => {
  it.each<[string, DayRange]>([
    ["a range whose start is after its end", { startDate: day("2030-06-12"), endDate: day("2030-06-10") }],
    ["a range with an invalid start Date", { startDate: new Date(Number.NaN), endDate: day("2030-06-10") }],
    ["a range with an invalid end Date", { startDate: day("2030-06-10"), endDate: new Date(Number.NaN) }],
  ])("rejects %s with a RangeError without requesting a client", async (_label, range) => {
    const getClient = vi.fn<() => LoanRequestDb>(() => {
      throw new Error("the database client must not be requested");
    });

    await expect(
      createLoanRequest(USER, { communityId: COMMUNITY_ID, itemId: ITEM_ID, range }, getClient),
    ).rejects.toThrow(RangeError);
    expect(getClient).not.toHaveBeenCalled();
  });
});
