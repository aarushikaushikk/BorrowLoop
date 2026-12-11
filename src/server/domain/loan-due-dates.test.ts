import { describe, expect, it, vi } from "vitest";
import { isDueTomorrow, isOverdue, type DueDateLoan } from "@/server/domain/loan-due-dates";
import type { LoanState } from "@/server/domain/loan-lifecycle";

vi.mock("server-only", () => ({}));

// US-6 (#12), domain rules only (no job, no notifier, no database):
// - AC2: "Given a loan due tomorrow, when the daily job runs, then the borrower
//   gets a reminder." Tested here as the pure eligibility rule `isDueTomorrow`.
// - AC3: "Given a loan past its due date, when viewed, then it is marked
//   Overdue for both parties." Tested here as the pure rule `isOverdue`.
//
// PROVISIONAL rules, decided for this checkpoint (2026-12-11) and pending team
// confirmation (D9 reminders, D13 date and time-zone model):
// - Only PICKED_UP loans are eligible for either rule. Every other state is
//   false, even with dates that would otherwise qualify.
// - Days are UTC calendar days. `endDate` is a `@db.Date` value: UTC midnight
//   of the last loan day, inclusive. `now` is any instant; only its UTC
//   calendar day counts.
// - isDueTomorrow: the endDate day equals the UTC day of `now` + 1.
// - isOverdue: the UTC day of `now` is strictly after the endDate day. Due
//   today is not overdue.

/** A `@db.Date`-style value: the given calendar day at UTC midnight. */
function day(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

/** An exact instant, written with an explicit `Z` (UTC) suffix. */
function at(isoUtc: string): Date {
  return new Date(isoUtc);
}

function pickedUp(endDate: string): DueDateLoan {
  return { state: "PICKED_UP", endDate: day(endDate) };
}

const NOT_PICKED_UP: readonly LoanState[] = ["REQUESTED", "APPROVED", "RETURNED", "DECLINED", "CANCELLED"];

describe("AC2: isDueTomorrow (reminder eligibility)", () => {
  it.each([
    ["at the start of today", "2026-12-12", at("2026-12-11T00:00:00.000Z")],
    ["at midday today", "2026-12-12", at("2026-12-11T12:00:00.000Z")],
    ["at the last millisecond of today", "2026-12-12", at("2026-12-11T23:59:59.999Z")],
    ["across a month and year boundary", "2027-01-01", at("2026-12-31T09:00:00.000Z")],
    ["across the end of February in a non-leap year", "2027-03-01", at("2027-02-28T09:00:00.000Z")],
    ["across a 30-day month boundary", "2026-12-01", at("2026-11-30T09:00:00.000Z")],
  ])("is true for a picked-up loan ending tomorrow, %s", (_label, endDate, now) => {
    expect(isDueTomorrow(pickedUp(endDate), now)).toBe(true);
  });

  it.each([
    ["ends today", "2026-12-11", at("2026-12-11T09:00:00.000Z")],
    ["ends the day after tomorrow", "2026-12-13", at("2026-12-11T09:00:00.000Z")],
    ["ended yesterday", "2026-12-10", at("2026-12-11T09:00:00.000Z")],
    ["ended a week ago", "2026-12-04", at("2026-12-11T09:00:00.000Z")],
  ])("is false for a picked-up loan that %s", (_label, endDate, now) => {
    expect(isDueTomorrow(pickedUp(endDate), now)).toBe(false);
  });

  it("switches at UTC midnight: 23:59:59.999Z counts the next day as tomorrow, 00:00:00.000Z does not", () => {
    const loan = pickedUp("2026-12-12");
    expect(isDueTomorrow(loan, at("2026-12-11T23:59:59.999Z"))).toBe(true);
    expect(isDueTomorrow(loan, at("2026-12-12T00:00:00.000Z"))).toBe(false);
  });

  it("uses the UTC day, not a positive-offset local day", () => {
    // 2026-12-10T20:00Z is still Dec 10 in UTC, but already Dec 11 in UTC+9.
    const now = at("2026-12-10T20:00:00.000Z");
    expect(isDueTomorrow(pickedUp("2026-12-11"), now)).toBe(true);
    expect(isDueTomorrow(pickedUp("2026-12-12"), now)).toBe(false);
  });
});

describe("AC3: isOverdue (overdue indicator)", () => {
  it.each([
    ["at the start of the end day", at("2026-12-11T00:00:00.000Z")],
    ["at midday on the end day", at("2026-12-11T12:00:00.000Z")],
    ["at the last millisecond of the end day", at("2026-12-11T23:59:59.999Z")],
  ])("is false for a picked-up loan due today, %s", (_label, now) => {
    expect(isOverdue(pickedUp("2026-12-11"), now)).toBe(false);
  });

  it("is true from 00:00:00.000Z on the day after the end date", () => {
    expect(isOverdue(pickedUp("2026-12-11"), at("2026-12-12T00:00:00.000Z"))).toBe(true);
  });

  it.each([
    ["several days past", "2026-12-05", at("2026-12-11T09:00:00.000Z")],
    ["past across a year boundary", "2026-12-31", at("2027-01-01T00:00:00.000Z")],
    ["past across the end of February in a non-leap year", "2027-02-28", at("2027-03-01T00:00:00.000Z")],
  ])("is true for a picked-up loan %s", (_label, endDate, now) => {
    expect(isOverdue(pickedUp(endDate), now)).toBe(true);
  });

  it.each([
    ["ending tomorrow", "2026-12-12"],
    ["ending next month", "2027-01-15"],
  ])("is false for a picked-up loan %s", (_label, endDate) => {
    expect(isOverdue(pickedUp(endDate), at("2026-12-11T09:00:00.000Z"))).toBe(false);
  });

  it("uses the UTC day, not a positive-offset local day", () => {
    // 2026-12-11T20:00Z is still Dec 11 in UTC (due today), but Dec 12 in UTC+9.
    expect(isOverdue(pickedUp("2026-12-11"), at("2026-12-11T20:00:00.000Z"))).toBe(false);
  });
});

describe("AC2/AC3: only PICKED_UP loans are eligible (provisional)", () => {
  it.each(NOT_PICKED_UP)("isDueTomorrow is false for a %s loan ending tomorrow", (state) => {
    const loan: DueDateLoan = { state, endDate: day("2026-12-12") };
    expect(isDueTomorrow(loan, at("2026-12-11T09:00:00.000Z"))).toBe(false);
  });

  it.each(NOT_PICKED_UP)("isOverdue is false for a %s loan whose end date has passed", (state) => {
    const loan: DueDateLoan = { state, endDate: day("2026-12-05") };
    expect(isOverdue(loan, at("2026-12-11T09:00:00.000Z"))).toBe(false);
  });
});

describe("AC2/AC3: inputs are not mutated", () => {
  it("leaves the loan's endDate and the now instant unchanged", () => {
    const loan = pickedUp("2026-12-12");
    const now = at("2026-12-11T23:59:59.999Z");
    const endBefore = loan.endDate.getTime();
    const nowBefore = now.getTime();

    isDueTomorrow(loan, now);
    isOverdue(loan, now);

    expect(loan.endDate.getTime()).toBe(endBefore);
    expect(now.getTime()).toBe(nowBefore);
    expect(loan.state).toBe("PICKED_UP");
  });
});
