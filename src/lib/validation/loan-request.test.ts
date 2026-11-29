import { describe, expect, it } from "vitest";
import { parseReviewLoanRequest } from "@/lib/validation/loan-request";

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
