import { describe, expect, it, vi } from "vitest";
import { decideLoanRequest, hasConflict, rangesOverlap, type DayRange } from "@/server/domain/booking";

vi.mock("server-only", () => ({}));

/** A `@db.Date`-style value: the given calendar day at UTC midnight. */
function day(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

function range(start: string, end: string): DayRange {
  return { startDate: day(start), endDate: day(end) };
}

describe("rangesOverlap (inclusive calendar days)", () => {
  it.each([
    ["the same single day", range("2026-12-05", "2026-12-05"), range("2026-12-05", "2026-12-05")],
    ["the same range", range("2026-12-01", "2026-12-03"), range("2026-12-01", "2026-12-03")],
    ["ranges sharing a start day", range("2026-12-01", "2026-12-02"), range("2026-12-01", "2026-12-09")],
    ["ranges sharing an end day", range("2026-12-01", "2026-12-09"), range("2026-12-07", "2026-12-09")],
    ["one range ending on the day the other starts", range("2026-12-01", "2026-12-05"), range("2026-12-05", "2026-12-08")],
    ["a partial overlap", range("2026-12-01", "2026-12-05"), range("2026-12-03", "2026-12-08")],
    ["a range contained in the other", range("2026-12-01", "2026-12-10"), range("2026-12-04", "2026-12-06")],
    ["a single day inside a longer range", range("2026-12-01", "2026-12-10"), range("2026-12-10", "2026-12-10")],
    ["ranges across a year boundary", range("2026-12-30", "2027-01-02"), range("2027-01-01", "2027-01-05")],
  ])("reports %s as overlapping, in either order", (_label, a, b) => {
    expect(rangesOverlap(a, b)).toBe(true);
    expect(rangesOverlap(b, a)).toBe(true);
  });

  it.each([
    ["adjacent days", range("2026-12-01", "2026-12-04"), range("2026-12-05", "2026-12-08")],
    ["adjacent single days", range("2026-12-04", "2026-12-04"), range("2026-12-05", "2026-12-05")],
    ["ranges a week apart", range("2026-12-01", "2026-12-03"), range("2026-12-10", "2026-12-12")],
    ["adjacent days across a month boundary", range("2026-11-25", "2026-11-30"), range("2026-12-01", "2026-12-02")],
  ])("reports %s as not overlapping, in either order", (_label, a, b) => {
    expect(rangesOverlap(a, b)).toBe(false);
    expect(rangesOverlap(b, a)).toBe(false);
  });

  it("compares dates by value, not by object identity", () => {
    const a = range("2026-12-05", "2026-12-05");
    const b = range("2026-12-05", "2026-12-05");
    expect(a.startDate).not.toBe(b.startDate);
    expect(rangesOverlap(a, b)).toBe(true);
  });

  it("throws a RangeError for a range whose start is after its end", () => {
    expect(() => rangesOverlap(range("2026-12-05", "2026-12-04"), range("2026-12-01", "2026-12-10"))).toThrow(
      RangeError,
    );
    expect(() => rangesOverlap(range("2026-12-01", "2026-12-10"), range("2026-12-05", "2026-12-04"))).toThrow(
      RangeError,
    );
  });

  it("throws a RangeError for an invalid Date", () => {
    const invalid: DayRange = { startDate: new Date(Number.NaN), endDate: day("2026-12-05") };
    expect(() => rangesOverlap(invalid, range("2026-12-01", "2026-12-10"))).toThrow(RangeError);
    expect(() => rangesOverlap(range("2026-12-01", "2026-12-10"), invalid)).toThrow(RangeError);
  });
});

describe("hasConflict", () => {
  const requested = range("2026-12-05", "2026-12-07");

  it("reports no conflict when nothing is unavailable", () => {
    expect(hasConflict(requested, [])).toBe(false);
  });

  it("reports a conflict when any one unavailable range overlaps", () => {
    expect(
      hasConflict(requested, [range("2026-11-20", "2026-11-22"), range("2026-12-07", "2026-12-09"), range("2026-12-20", "2026-12-21")]),
    ).toBe(true);
  });

  it("reports no conflict when unavailable ranges only touch the adjacent days", () => {
    expect(hasConflict(requested, [range("2026-12-01", "2026-12-04"), range("2026-12-08", "2026-12-10")])).toBe(false);
  });

  it("reports a conflict when the request covers an unavailable range", () => {
    expect(hasConflict(range("2026-12-01", "2026-12-31"), [range("2026-12-15", "2026-12-15")])).toBe(true);
  });
});

// Cycle 2: the requested range itself is validated before any conflict check,
// even when there is nothing to compare it against.
describe("range validation before conflict checks", () => {
  const inverted = range("2026-12-07", "2026-12-05");
  const invalidDate: DayRange = { startDate: new Date(Number.NaN), endDate: day("2026-12-05") };

  it.each([
    ["a range whose start is after its end", inverted],
    ["a range with an invalid Date", invalidDate],
  ])("hasConflict throws a RangeError for %s even with no unavailable ranges", (_label, bad) => {
    expect(() => hasConflict(bad, [])).toThrow(RangeError);
  });

  it.each([
    ["a range whose start is after its end", inverted],
    ["a range with an invalid Date", invalidDate],
  ])("decideLoanRequest throws a RangeError for %s even with no unavailable ranges", (_label, bad) => {
    expect(() =>
      decideLoanRequest({ requesterId: "borrower-user-id", ownerId: "owner-user-id", range: bad, unavailable: [] }),
    ).toThrow(RangeError);
  });

  it("decideLoanRequest validates the range before the ownership check", () => {
    expect(() =>
      decideLoanRequest({ requesterId: "owner-user-id", ownerId: "owner-user-id", range: inverted, unavailable: [] }),
    ).toThrow(RangeError);
  });
});

describe("decideLoanRequest", () => {
  const OWNER = "owner-user-id";
  const BORROWER = "borrower-user-id";
  const requested = range("2026-12-05", "2026-12-07");

  it("rejects a request for the requester's own item (AC4)", () => {
    expect(decideLoanRequest({ requesterId: OWNER, ownerId: OWNER, range: requested, unavailable: [] })).toBe(
      "own_item",
    );
  });

  it("reports own_item before checking dates, so the owner learns nothing about bookings", () => {
    expect(
      decideLoanRequest({
        requesterId: OWNER,
        ownerId: OWNER,
        range: requested,
        unavailable: [range("2026-12-06", "2026-12-06")],
      }),
    ).toBe("own_item");
  });

  it("rejects a request overlapping an unavailable range (AC1)", () => {
    expect(
      decideLoanRequest({
        requesterId: BORROWER,
        ownerId: OWNER,
        range: requested,
        unavailable: [range("2026-12-06", "2026-12-10")],
      }),
    ).toBe("unavailable");
  });

  it("rejects a request that shares only a boundary day with an unavailable range", () => {
    expect(
      decideLoanRequest({
        requesterId: BORROWER,
        ownerId: OWNER,
        range: requested,
        unavailable: [range("2026-12-01", "2026-12-05")],
      }),
    ).toBe("unavailable");
  });

  it("allows another member's request when the dates are free", () => {
    expect(decideLoanRequest({ requesterId: BORROWER, ownerId: OWNER, range: requested, unavailable: [] })).toBe("ok");
  });

  it("allows a request whose neighbours are unavailable but whose own days are free", () => {
    expect(
      decideLoanRequest({
        requesterId: BORROWER,
        ownerId: OWNER,
        range: requested,
        unavailable: [range("2026-12-01", "2026-12-04"), range("2026-12-08", "2026-12-09")],
      }),
    ).toBe("ok");
  });
});
