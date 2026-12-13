import { describe, expect, it } from "vitest";
import { REVIEW_REASON_CODES } from "@/lib/items/review-reasons";
import {
  DISMISS_REASON_CODES,
  MODERATION_NOTE_MAX,
  REPORT_REASON_CODES,
  moderationDecisionSchema,
  reportInputSchema,
} from "./moderation";

// US-8 (#21) AC1 and AC3: validation of a member's report and of an admin's
// decision on it. Pure Zod schemas, no I/O.

/** True when the parse failed with an issue on the given field. */
function failsOn(result: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }, field: string) {
  return !result.success && (result.error?.issues ?? []).some((issue) => issue.path[0] === field);
}

describe("AC1: reportInputSchema", () => {
  it("MODERATION_NOTE_MAX is 500", () => {
    expect(MODERATION_NOTE_MAX).toBe(500);
  });

  it.each(REPORT_REASON_CODES.filter((code) => code !== "OTHER"))("accepts reason %s without a note", (reason) => {
    expect(reportInputSchema.parse({ reason })).toStrictEqual({ reason, note: null });
  });

  it("accepts a reason with a note and returns the trimmed note", () => {
    expect(reportInputSchema.parse({ reason: "MISLEADING", note: "  Photo shows a different drill.  " })).toStrictEqual({
      reason: "MISLEADING",
      note: "Photo shows a different drill.",
    });
  });

  it.each([
    ["undefined", undefined],
    ["null", null],
    ["an empty string", ""],
    ["only spaces and line breaks", "  \r\n \n  "],
  ])("turns a note of %s into null when the reason doesn't need one", (_label, note) => {
    expect(reportInputSchema.parse({ reason: "WEAPON", note })).toStrictEqual({ reason: "WEAPON", note: null });
  });

  it("accepts OTHER with a note", () => {
    expect(reportInputSchema.parse({ reason: "OTHER", note: "Looks stolen." })).toStrictEqual({
      reason: "OTHER",
      note: "Looks stolen.",
    });
  });

  it.each([
    ["no note", undefined],
    ["a null note", null],
    ["an empty note", ""],
    ["a note of only spaces", "     "],
  ])("rejects OTHER with %s, on the note field", (_label, note) => {
    expect(failsOn(reportInputSchema.safeParse({ reason: "OTHER", note }), "note")).toBe(true);
  });

  it("accepts a note of exactly 500 characters after trimming", () => {
    const result = reportInputSchema.safeParse({ reason: "WEAPON", note: `  ${"a".repeat(500)}  ` });

    expect(result.success).toBe(true);
    expect(result.success && result.data.note).toBe("a".repeat(500));
  });

  it("rejects a note of 501 characters after trimming", () => {
    expect(reportInputSchema.safeParse({ reason: "WEAPON", note: "a".repeat(501) }).success).toBe(false);
  });

  it("counts a line break as one character (CRLF is normalized before the length check)", () => {
    const exactly500 = `${"a\r\n".repeat(249)}ab`;
    const exactly501 = `${"a\r\n".repeat(249)}abc`;

    expect(reportInputSchema.safeParse({ reason: "WEAPON", note: exactly500 }).success).toBe(true);
    expect(reportInputSchema.safeParse({ reason: "WEAPON", note: exactly501 }).success).toBe(false);
  });

  it.each([
    ["a missing reason", {}],
    ["an unknown reason", { reason: "SPAM" }],
    ["a lower-case reason", { reason: "weapon" }],
    ["an admin dismiss reason", { reason: "NO_VIOLATION" }],
    ["a review-only reason", { reason: "PHOTO_UNCLEAR" }],
    ["a non-string reason", { reason: 1 }],
    ["a non-string note", { reason: "WEAPON", note: 42 }],
    ["an array note", { reason: "WEAPON", note: ["x"] }],
  ])("rejects %s", (_label, input) => {
    expect(reportInputSchema.safeParse(input).success).toBe(false);
  });

  it("rejects input that isn't an object", () => {
    expect(reportInputSchema.safeParse(null).success).toBe(false);
    expect(reportInputSchema.safeParse("WEAPON").success).toBe(false);
  });
});

describe("AC3: moderationDecisionSchema, dismiss", () => {
  it.each(DISMISS_REASON_CODES.filter((code) => code !== "OTHER"))("accepts dismissing with %s and no note", (reason) => {
    expect(moderationDecisionSchema.parse({ decision: "dismiss", reason })).toStrictEqual({
      decision: "dismiss",
      reason,
      note: null,
    });
  });

  it("accepts dismissing with OTHER and a trimmed note", () => {
    expect(moderationDecisionSchema.parse({ decision: "dismiss", reason: "OTHER", note: "  Fine as listed. " })).toStrictEqual({
      decision: "dismiss",
      reason: "OTHER",
      note: "Fine as listed.",
    });
  });

  it.each([
    ["no note", undefined],
    ["an empty note", ""],
    ["a note of only spaces", "   "],
  ])("rejects dismissing with OTHER and %s, on the note field", (_label, note) => {
    expect(failsOn(moderationDecisionSchema.safeParse({ decision: "dismiss", reason: "OTHER", note }), "note")).toBe(true);
  });

  it("rejects a dismiss reason that is only valid for removal (WEAPON)", () => {
    expect(moderationDecisionSchema.safeParse({ decision: "dismiss", reason: "WEAPON" }).success).toBe(false);
  });

  it("accepts a note of 500 and rejects 501 characters after trimming", () => {
    expect(
      moderationDecisionSchema.safeParse({ decision: "dismiss", reason: "NO_VIOLATION", note: ` ${"a".repeat(500)} ` }).success,
    ).toBe(true);
    expect(
      moderationDecisionSchema.safeParse({ decision: "dismiss", reason: "NO_VIOLATION", note: "a".repeat(501) }).success,
    ).toBe(false);
  });
});

describe("AC3: moderationDecisionSchema, remove", () => {
  it.each(REVIEW_REASON_CODES.filter((code) => code !== "OTHER"))("accepts removing with %s and no note", (reason) => {
    expect(moderationDecisionSchema.parse({ decision: "remove", reason })).toStrictEqual({
      decision: "remove",
      reason,
      note: null,
    });
  });

  it("accepts removing with OTHER and a trimmed note", () => {
    expect(moderationDecisionSchema.parse({ decision: "remove", reason: "OTHER", note: " Recalled product. " })).toStrictEqual({
      decision: "remove",
      reason: "OTHER",
      note: "Recalled product.",
    });
  });

  it.each([
    ["no note", undefined],
    ["an empty note", ""],
    ["a note of only spaces", "   "],
  ])("rejects removing with OTHER and %s, on the note field", (_label, note) => {
    expect(failsOn(moderationDecisionSchema.safeParse({ decision: "remove", reason: "OTHER", note }), "note")).toBe(true);
  });

  it.each(["NO_VIOLATION", "DUPLICATE"])("rejects the dismiss-only reason %s on a removal", (reason) => {
    expect(moderationDecisionSchema.safeParse({ decision: "remove", reason }).success).toBe(false);
  });

  it("accepts a note of 500 and rejects 501 characters after trimming", () => {
    expect(
      moderationDecisionSchema.safeParse({ decision: "remove", reason: "WEAPON", note: ` ${"a".repeat(500)} ` }).success,
    ).toBe(true);
    expect(moderationDecisionSchema.safeParse({ decision: "remove", reason: "WEAPON", note: "a".repeat(501) }).success).toBe(
      false,
    );
  });
});

describe("AC3/AC6: moderationDecisionSchema, invalid input", () => {
  it.each([
    ["an unknown decision", { decision: "approve", reason: "WEAPON" }],
    ["an unknown decision word", { decision: "delete", reason: "WEAPON" }],
    ["an upper-case decision", { decision: "REMOVE", reason: "WEAPON" }],
    ["a missing decision", { reason: "WEAPON" }],
    ["a dismissal without a reason", { decision: "dismiss" }],
    ["a removal without a reason", { decision: "remove" }],
    ["an unknown reason", { decision: "remove", reason: "SPAM" }],
    ["a non-string reason", { decision: "remove", reason: 5 }],
    ["a non-string note", { decision: "remove", reason: "WEAPON", note: 7 }],
  ])("rejects %s", (_label, input) => {
    expect(moderationDecisionSchema.safeParse(input).success).toBe(false);
  });

  it("rejects input that isn't an object", () => {
    expect(moderationDecisionSchema.safeParse(undefined).success).toBe(false);
  });
});
