import { describe, expect, it } from "vitest";
import { parseRateLoanInput } from "@/lib/validation/rating";

// US-7 (#20): a rating submits only the loan ID and a 1–5 score. The rater,
// the person rated and the loan's state come from the session and the database.

const LOAN_ID = "clx0loan000000001";

describe("parseRateLoanInput", () => {
  it.each<[string, number]>([
    ["1", 1],
    ["2", 2],
    ["3", 3],
    ["4", 4],
    ["5", 5],
  ])("accepts the score %s as the number %i", (score, expected) => {
    expect(parseRateLoanInput({ loanId: LOAN_ID, score })).toEqual({ loanId: LOAN_ID, score: expected });
  });

  it.each<[string, unknown]>([
    ["0", "0"],
    ["6", "6"],
    ["a decimal", "3.5"],
    ["a padded score", " 3"],
    ["a leading zero", "03"],
    ["an empty score", ""],
    ["a word", "five"],
    ["a negative score", "-1"],
    ["a File", new Blob(["3"])],
    ["a number instead of form text", 3],
  ])("rejects %s as the score", (_label, score) => {
    expect(parseRateLoanInput({ loanId: LOAN_ID, score })).toBeNull();
  });

  it("rejects a missing score", () => {
    expect(parseRateLoanInput({ loanId: LOAN_ID })).toBeNull();
  });

  it.each<[string, unknown]>([
    ["a missing loan ID", undefined],
    ["an empty loan ID", ""],
    ["a loan ID with unsafe characters", "loan/../1"],
    ["a loan ID over 64 characters", "x".repeat(65)],
    ["a File as the loan ID", new Blob(["x"])],
  ])("rejects %s", (_label, loanId) => {
    expect(parseRateLoanInput({ loanId, score: "4" })).toBeNull();
  });

  it.each([null, "4", []])("rejects the non-object %j", (input) => {
    expect(parseRateLoanInput(input)).toBeNull();
  });

  it.each(["raterId", "rateeId", "comment", "status", "communityId", "createdAt"])(
    "rejects a client-supplied %s instead of ignoring it",
    (field) => {
      expect(parseRateLoanInput({ loanId: LOAN_ID, score: "4", [field]: "x" })).toBeNull();
    },
  );
});
