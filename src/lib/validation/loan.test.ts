import { describe, expect, it } from "vitest";
import { parseLoanActionInput } from "@/lib/validation/loan";

// US-6 (#12) AC1: pickup, return and cancel submit only the loan ID. The
// actor, status and dates come from the session and the database.

describe("parseLoanActionInput", () => {
  it.each(["clx0loan000000001", "a", "A_b-9", "x".repeat(64)])("accepts the loan ID %s", (loanId) => {
    expect(parseLoanActionInput({ loanId })).toEqual({ loanId });
  });

  it.each<[string, unknown]>([
    ["a missing loan ID", {}],
    ["an empty loan ID", { loanId: "" }],
    ["a loan ID over 64 characters", { loanId: "x".repeat(65) }],
    ["a loan ID with unsafe characters", { loanId: "loan/../1" }],
    ["a non-string loan ID", { loanId: 42 }],
    ["a File in place of the loan ID", { loanId: new Blob(["x"]) }],
    ["null", null],
    ["a string", "clx0loan000000001"],
  ])("rejects %s", (_label, input) => {
    expect(parseLoanActionInput(input)).toBeNull();
  });

  it.each(["status", "borrowerId", "lenderId", "role", "pickedUpAt", "communityId"])(
    "rejects a client-supplied %s instead of ignoring it",
    (field) => {
      expect(parseLoanActionInput({ loanId: "clx0loan000000001", [field]: "x" })).toBeNull();
    },
  );
});
