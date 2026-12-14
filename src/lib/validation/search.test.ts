import { describe, expect, it } from "vitest";
import { LOAN_REQUEST_MESSAGES } from "@/lib/validation/loan-request";
import {
  OPEN_REQUEST_MESSAGES,
  SEARCH_MESSAGES,
  parseOpenRequestId,
  parseOpenRequestInput,
  parseSearchInput,
} from "@/lib/validation/search";

// US-4 (#10): Zod at the boundary for the search page's params and the open
// request form. Date rules are US-3/US-5's (inclusive, not in the past).

const TODAY = "2026-12-14";

describe("parseSearchInput", () => {
  it("returns no search when nothing was submitted", () => {
    expect(parseSearchInput({}, TODAY)).toStrictEqual({ ok: true, value: null });
    expect(parseSearchInput({ q: "   " }, TODAY)).toStrictEqual({ ok: true, value: null });
  });

  it("trims the text and has no dates when none were given", () => {
    expect(parseSearchInput({ q: "  drill this Saturday  " }, TODAY)).toStrictEqual({
      ok: true,
      value: { q: "drill this Saturday", startDate: null, endDate: null },
    });
  });

  it.each([
    ["x", false],
    ["xx", true],
    ["x".repeat(200), true],
    ["x".repeat(201), false],
  ])("checks the length after trimming (%#)", (q, ok) => {
    expect(parseSearchInput({ q: ` ${q} ` }, TODAY).ok).toBe(ok);
  });

  it("uses its own messages for too-short and too-long text", () => {
    expect(parseSearchInput({ q: "x" }, TODAY)).toStrictEqual({
      ok: false,
      fieldErrors: { q: SEARCH_MESSAGES.queryTooShort },
    });
    expect(parseSearchInput({ q: "x".repeat(201) }, TODAY)).toStrictEqual({
      ok: false,
      fieldErrors: { q: SEARCH_MESSAGES.queryTooLong },
    });
  });

  it("accepts dates from the form, which override any in the text", () => {
    expect(parseSearchInput({ q: "drill", startDate: "2026-12-19", endDate: "2026-12-20" }, TODAY)).toStrictEqual({
      ok: true,
      value: { q: "drill", startDate: "2026-12-19", endDate: "2026-12-20" },
    });
  });

  it("treats empty date fields as no dates", () => {
    expect(parseSearchInput({ q: "drill", startDate: "", endDate: "" }, TODAY)).toStrictEqual({
      ok: true,
      value: { q: "drill", startDate: null, endDate: null },
    });
  });

  it("applies the loan request date rules", () => {
    expect(parseSearchInput({ q: "drill", startDate: "2026-12-01", endDate: "2026-12-02" }, TODAY)).toStrictEqual({
      ok: false,
      fieldErrors: { startDate: LOAN_REQUEST_MESSAGES.startDatePast },
    });
    expect(parseSearchInput({ q: "drill", startDate: "2026-12-20", endDate: "2026-12-19" }, TODAY)).toStrictEqual({
      ok: false,
      fieldErrors: { endDate: LOAN_REQUEST_MESSAGES.endDateBeforeStart },
    });
  });

  it("needs both dates when one is given", () => {
    expect(parseSearchInput({ q: "drill", startDate: "2026-12-19" }, TODAY)).toStrictEqual({
      ok: false,
      fieldErrors: { endDate: LOAN_REQUEST_MESSAGES.endDateInvalid },
    });
  });

  it("rejects repeated params (arrays) rather than picking one", () => {
    expect(parseSearchInput({ q: ["drill", "tent"] }, TODAY).ok).toBe(false);
  });
});

describe("parseOpenRequestInput", () => {
  it("trims the description and normalizes line breaks", () => {
    expect(parseOpenRequestInput({ description: "  A tent\r\nfor two  " }, TODAY)).toStrictEqual({
      ok: true,
      value: { description: "A tent\nfor two", startDate: null, endDate: null },
    });
  });

  it.each([
    ["", false],
    ["   ", false],
    ["x", true],
    ["x".repeat(500), true],
    ["x".repeat(501), false],
  ])("checks the description length after trimming (%#)", (description, ok) => {
    expect(parseOpenRequestInput({ description: ` ${description} ` }, TODAY).ok).toBe(ok);
  });

  it("uses its own messages for a missing or too-long description", () => {
    expect(parseOpenRequestInput({ description: " " }, TODAY)).toStrictEqual({
      ok: false,
      fieldErrors: { description: OPEN_REQUEST_MESSAGES.descriptionRequired },
    });
    expect(parseOpenRequestInput({ description: "x".repeat(501) }, TODAY)).toStrictEqual({
      ok: false,
      fieldErrors: { description: OPEN_REQUEST_MESSAGES.descriptionTooLong },
    });
  });

  it("accepts an optional date range with the loan request rules", () => {
    expect(
      parseOpenRequestInput({ description: "Tent", startDate: "2026-12-19", endDate: "2026-12-20" }, TODAY),
    ).toStrictEqual({ ok: true, value: { description: "Tent", startDate: "2026-12-19", endDate: "2026-12-20" } });
    expect(
      parseOpenRequestInput({ description: "Tent", startDate: "2026-12-01", endDate: "2026-12-02" }, TODAY),
    ).toStrictEqual({ ok: false, fieldErrors: { startDate: LOAN_REQUEST_MESSAGES.startDatePast } });
  });

  it("rejects fields the server derives, such as the requester or community", () => {
    expect(parseOpenRequestInput({ description: "Tent", requesterId: "attacker" }, TODAY).ok).toBe(false);
    expect(parseOpenRequestInput({ description: "Tent", communityId: "clx0other0000001" }, TODAY).ok).toBe(false);
    expect(parseOpenRequestInput({ description: "Tent", status: "CLOSED" }, TODAY).ok).toBe(false);
  });
});

describe("parseOpenRequestId", () => {
  it("accepts an ID in the shared format", () => {
    expect(parseOpenRequestId("clx0request000001")).toBe("clx0request000001");
  });

  it.each([[null], [""], [123], ["not an id!"]])("rejects %j", (value) => {
    expect(parseOpenRequestId(value)).toBeNull();
  });
});
