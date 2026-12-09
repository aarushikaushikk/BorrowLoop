import { describe, expect, it } from "vitest";
import {
  REVIEW_NOTE_MAX,
  REVIEW_REASON_CODES,
  REVIEW_REASON_LABELS,
  reviewDecisionSchema,
  toReviewReason,
} from "./review-reasons";

// US-2 admin review (AC5, AC7): the fixed rejection reasons and the rules for
// the admin's note. Review Focus 1: a note of only spaces with reason OTHER
// must fail as "note required", never be saved as an empty note.

/** The parsed decision, after asserting the input was accepted. */
function accepted(input: unknown): unknown {
  const result = reviewDecisionSchema.safeParse(input);
  expect(result.success).toBe(true);
  return result.success ? result.data : undefined;
}

/** The issue paths of a failed parse, so tests can check which field failed. */
function issuePaths(input: unknown): PropertyKey[][] {
  const result = reviewDecisionSchema.safeParse(input);
  expect(result.success).toBe(false);
  return result.success ? [] : result.error.issues.map((issue) => issue.path);
}

describe("REVIEW_REASON_CODES", () => {
  it("is the fixed list of ten codes from the design", () => {
    expect(REVIEW_REASON_CODES).toStrictEqual([
      "WEAPON",
      "DRUGS",
      "ALCOHOL_TOBACCO",
      "PRESCRIPTION_MEDS",
      "HAZARDOUS",
      "ADULT",
      "ID_DOCUMENTS",
      "PHOTO_UNCLEAR",
      "DETAILS_INCOMPLETE",
      "OTHER",
    ]);
  });

  it("has a lender-facing label for every code, and no label without a code", () => {
    expect(Object.keys(REVIEW_REASON_LABELS).sort()).toStrictEqual([...REVIEW_REASON_CODES].sort());
    expect(REVIEW_REASON_LABELS).toStrictEqual({
      WEAPON: "Weapon",
      DRUGS: "Drugs",
      ALCOHOL_TOBACCO: "Alcohol or tobacco",
      PRESCRIPTION_MEDS: "Prescription medication",
      HAZARDOUS: "Hazardous item",
      ADULT: "Adult content",
      ID_DOCUMENTS: "ID or personal documents",
      PHOTO_UNCLEAR: "Photo unclear",
      DETAILS_INCOMPLETE: "Details incomplete or inaccurate",
      OTHER: "Other",
    });
  });

  it("caps the note at 500 characters", () => {
    expect(REVIEW_NOTE_MAX).toBe(500);
  });
});

describe("reviewDecisionSchema approve", () => {
  it("accepts approve", () => {
    expect(accepted({ decision: "approve" })).toStrictEqual({ decision: "approve" });
  });

  it("rejects an unknown decision", () => {
    expect(reviewDecisionSchema.safeParse({ decision: "publish" }).success).toBe(false);
  });
});

describe("reviewDecisionSchema reject", () => {
  it("accepts PHOTO_UNCLEAR with no note, as note null", () => {
    expect(accepted({ decision: "reject", reason: "PHOTO_UNCLEAR", note: null })).toStrictEqual({
      decision: "reject",
      reason: "PHOTO_UNCLEAR",
      note: null,
    });
  });

  it("treats a missing note as null for a reason other than OTHER", () => {
    expect(accepted({ decision: "reject", reason: "WEAPON" })).toStrictEqual({
      decision: "reject",
      reason: "WEAPON",
      note: null,
    });
  });

  it("stores a whitespace-only note as null for a reason other than OTHER", () => {
    expect(accepted({ decision: "reject", reason: "DRUGS", note: " \n\t " })).toStrictEqual({
      decision: "reject",
      reason: "DRUGS",
      note: null,
    });
  });

  it.each([
    ["an unknown reason", { decision: "reject", reason: "SPAM", note: null }],
    ["a lower-case reason", { decision: "reject", reason: "weapon", note: null }],
    ["a missing reason", { decision: "reject", note: "Looks unsafe." }],
  ])("rejects %s", (_label, input) => {
    expect(issuePaths(input)).toContainEqual(["reason"]);
  });

  it.each([
    ["a missing note", { decision: "reject", reason: "OTHER" }],
    ["a null note", { decision: "reject", reason: "OTHER", note: null }],
    ["an empty note", { decision: "reject", reason: "OTHER", note: "" }],
    ["a note of only spaces", { decision: "reject", reason: "OTHER", note: "   " }],
    ["a note of only mixed whitespace", { decision: "reject", reason: "OTHER", note: " \n\t " }],
  ])("rejects OTHER with %s, as an error on the note", (_label, input) => {
    expect(issuePaths(input)).toStrictEqual([["note"]]);
  });

  it("accepts OTHER with a real note", () => {
    expect(
      accepted({ decision: "reject", reason: "OTHER", note: "Listed twice; keep the other one." }),
    ).toStrictEqual({ decision: "reject", reason: "OTHER", note: "Listed twice; keep the other one." });
  });

  it("accepts a note with surrounding spaces and stores it trimmed", () => {
    expect(
      accepted({ decision: "reject", reason: "OTHER", note: "  \n Please retake the photo. \t" }),
    ).toStrictEqual({ decision: "reject", reason: "OTHER", note: "Please retake the photo." });
  });

  it("accepts a note of exactly 500 characters after trimming", () => {
    const note = "a".repeat(REVIEW_NOTE_MAX);

    expect(accepted({ decision: "reject", reason: "OTHER", note: `  ${note}  ` })).toStrictEqual({
      decision: "reject",
      reason: "OTHER",
      note,
    });
  });

  it("rejects a note of 501 characters after trimming", () => {
    const input = { decision: "reject", reason: "PHOTO_UNCLEAR", note: ` ${"a".repeat(REVIEW_NOTE_MAX + 1)} ` };

    expect(issuePaths(input)).toStrictEqual([["note"]]);
  });

  // Browsers count a line break as one character for maxLength, but submit it
  // as CRLF. The limit must count it the way the admin saw it.
  it("counts a CRLF line break as one character, and stores it as LF", () => {
    const note = `${"a".repeat(250)}\r\n${"b".repeat(249)}`;

    expect(accepted({ decision: "reject", reason: "OTHER", note })).toStrictEqual({
      decision: "reject",
      reason: "OTHER",
      note: `${"a".repeat(250)}\n${"b".repeat(249)}`,
    });
  });

  it("still rejects a note over 500 characters once line breaks are counted as one", () => {
    const note = `${"a".repeat(250)}\r\n${"b".repeat(250)}`;

    expect(issuePaths({ decision: "reject", reason: "OTHER", note })).toStrictEqual([["note"]]);
  });

  it("rejects a note that isn't a string", () => {
    expect(issuePaths({ decision: "reject", reason: "WEAPON", note: 42 })).toStrictEqual([["note"]]);
  });
});

// The stored reason is read back for "My listings", notifications (#57) and the item page (#58).
describe("toReviewReason", () => {
  it.each(REVIEW_REASON_CODES)("returns the stored code %s unchanged", (code) => {
    expect(toReviewReason(code)).toBe(code);
  });

  it.each([null, "", "SAFETY_CHECK_FAILED", "weapon", " WEAPON"])(
    "returns null for %j, which isn't a code from the fixed list",
    (value) => {
      expect(toReviewReason(value)).toBeNull();
    },
  );
});
