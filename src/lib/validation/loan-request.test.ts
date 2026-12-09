import { describe, expect, it } from "vitest";
import { LOAN_REQUEST_MESSAGES, parseLoanRequestDates, parseReviewLoanRequest } from "@/lib/validation/loan-request";

// Cycle 4: the borrower's requested dates, against today's UTC date.
describe("parseLoanRequestDates", () => {
  const TODAY = "2026-11-27";

  it.each([
    ["a future range", "2026-12-01", "2026-12-03"],
    ["a range starting today", "2026-11-27", "2026-11-30"],
    ["a single day (end equals start)", "2026-12-05", "2026-12-05"],
    ["a single day today", "2026-11-27", "2026-11-27"],
    ["a leap day", "2028-02-29", "2028-03-01"],
  ])("accepts %s as inclusive calendar dates", (_label, startDate, endDate) => {
    expect(parseLoanRequestDates({ startDate, endDate }, TODAY)).toEqual({ ok: true, value: { startDate, endDate } });
  });

  it("rejects a start date in the past", () => {
    expect(parseLoanRequestDates({ startDate: "2026-11-26", endDate: "2026-12-01" }, TODAY)).toEqual({
      ok: false,
      fieldErrors: { startDate: LOAN_REQUEST_MESSAGES.startDatePast },
    });
  });

  it("rejects an end date before the start date", () => {
    expect(parseLoanRequestDates({ startDate: "2026-12-05", endDate: "2026-12-04" }, TODAY)).toEqual({
      ok: false,
      fieldErrors: { endDate: LOAN_REQUEST_MESSAGES.endDateBeforeStart },
    });
  });

  it.each([
    ["an impossible date", "2027-02-29"],
    ["a single-digit day", "2026-12-1"],
    ["a US-style date", "12/01/2026"],
    ["an empty string", ""],
    ["a number", 20261201],
    ["null", null],
    ["a file upload", new Blob(["2026-12-01"])],
  ])("rejects %s as either date", (_label, bad) => {
    expect(parseLoanRequestDates({ startDate: bad, endDate: "2026-12-03" }, TODAY)).toEqual({
      ok: false,
      fieldErrors: { startDate: LOAN_REQUEST_MESSAGES.startDateInvalid },
    });
    expect(parseLoanRequestDates({ startDate: "2026-12-01", endDate: bad }, TODAY)).toEqual({
      ok: false,
      fieldErrors: { endDate: LOAN_REQUEST_MESSAGES.endDateInvalid },
    });
  });

  it.each([
    ["missing fields", {}],
    ["null input", null],
    ["a bare string", "2026-12-01"],
  ])("reports both dates as invalid for %s", (_label, input) => {
    expect(parseLoanRequestDates(input, TODAY)).toEqual({
      ok: false,
      fieldErrors: {
        startDate: LOAN_REQUEST_MESSAGES.startDateInvalid,
        endDate: LOAN_REQUEST_MESSAGES.endDateInvalid,
      },
    });
  });

  it("returns only the two dates, ignoring a note (even an over-long one) and identity fields", () => {
    expect(
      parseLoanRequestDates(
        {
          startDate: "2026-12-01",
          endDate: "2026-12-03",
          note: "x".repeat(500),
          borrowerId: "attacker",
          status: "APPROVED",
        },
        TODAY,
      ),
    ).toEqual({ ok: true, value: { startDate: "2026-12-01", endDate: "2026-12-03" } });
  });

  it("throws a RangeError when today isn't a calendar date (a programming error)", () => {
    expect(() => parseLoanRequestDates({ startDate: "2026-12-01", endDate: "2026-12-03" }, "27/11/2026")).toThrow(
      RangeError,
    );
  });
});

describe("parseReviewLoanRequest", () => {
  it.each([
    ["a cuid-style ID", "clx0request000001"],
    ["a UUID", "550e8400-e29b-41d4-a716-446655440000"],
    ["an ID with underscores", "request_one"],
    ["a single character", "r"],
    ["an ID of exactly 64 characters", "r".repeat(64)],
  ])("accepts %s", (_label, requestId) => {
    expect(parseReviewLoanRequest({ requestId })).toEqual({ requestId });
  });

  it.each([
    ["an empty string", ""],
    ["an ID longer than 64 characters", "r".repeat(65)],
    ["a path traversal attempt", "../other"],
    ["inner whitespace", "a b"],
    ["leading whitespace", " abc"],
    ["a number", 123],
    ["null", null],
    ["a file upload", new Blob(["clx0request000001"])],
  ])("rejects %s as the request ID", (_label, requestId) => {
    expect(parseReviewLoanRequest({ requestId })).toBeNull();
  });

  it("rejects a missing request ID", () => {
    expect(parseReviewLoanRequest({})).toBeNull();
  });

  // Strict: these values are derived on the server and must never be confused
  // with client input (docs/security.md §3, §7).
  it.each([
    ["a client-supplied lenderId", { requestId: "clx0request000001", lenderId: "u1" }],
    ["a client-supplied borrowerId", { requestId: "clx0request000001", borrowerId: "u1" }],
    ["a client-supplied status", { requestId: "clx0request000001", status: "APPROVED" }],
    ["a client-supplied startDate", { requestId: "clx0request000001", startDate: "2026-12-01" }],
  ])("rejects %s", (_label, input) => {
    expect(parseReviewLoanRequest(input)).toBeNull();
  });

  it.each([
    ["null", null],
    ["undefined", undefined],
    ["a bare string", "clx0request000001"],
    ["an array", ["clx0request000001"]],
  ])("rejects %s as the whole input", (_label, input) => {
    expect(parseReviewLoanRequest(input)).toBeNull();
  });
});
