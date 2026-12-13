// Member reports and admin moderation decisions (US-8, #21).
// Client-safe: no secrets or server-only imports.
import { z } from "zod";
import { REVIEW_NOTE_MAX, REVIEW_REASON_CODES, reviewNoteSchema } from "@/lib/items/review-reasons";

/** Reason codes a member picks when reporting a live listing. */
export const REPORT_REASON_CODES = [
  "WEAPON",
  "DRUGS",
  "ALCOHOL_TOBACCO",
  "PRESCRIPTION_MEDS",
  "HAZARDOUS",
  "ADULT",
  "ID_DOCUMENTS",
  "MISLEADING",
  "OTHER", // requires a note
] as const;
export type ReportReasonCode = (typeof REPORT_REASON_CODES)[number];

/** Reason codes an admin picks when dismissing a report. OTHER requires a note. */
export const DISMISS_REASON_CODES = ["NO_VIOLATION", "DUPLICATE", "OTHER"] as const;
export type DismissReasonCode = (typeof DISMISS_REASON_CODES)[number];

/** Longest note (member's or admin's), in characters after trimming. */
export const MODERATION_NOTE_MAX = REVIEW_NOTE_MAX;

/** A member's validated report: a reason and an optional note (null when absent). */
export type ReportInput = { reason: ReportReasonCode; note: string | null };

/**
 * An admin's validated decision on an open report.
 * - dismiss: reason from DISMISS_REASON_CODES.
 * - remove: reason from REVIEW_REASON_CODES (src/lib/items/review-reasons.ts).
 */
export type ModerationDecisionInput =
  | { decision: "dismiss"; reason: DismissReasonCode; note: string | null }
  | { decision: "remove"; reason: string; note: string | null };

const noteRequiredForOther = (value: { reason: string; note: string | null }, ctx: z.RefinementCtx) => {
  if (value.reason === "OTHER" && value.note === null) {
    ctx.addIssue({ code: "custom", path: ["note"], message: "A note is required when the reason is Other." });
  }
};

/**
 * Validates untrusted form input `{ reason, note }` for a report. The note is
 * trimmed (null when empty), at most MODERATION_NOTE_MAX characters, and
 * required when the reason is OTHER. Unknown keys are dropped.
 */
export const reportInputSchema = z
  .object({ reason: z.enum(REPORT_REASON_CODES), note: reviewNoteSchema })
  .superRefine(noteRequiredForOther);

/**
 * Validates untrusted form input `{ decision, reason, note }` for a moderation
 * decision. A dismissal takes a DISMISS_REASON_CODES reason; a removal takes a
 * REVIEW_REASON_CODES reason. OTHER needs a note after trimming.
 */
export const moderationDecisionSchema = z.discriminatedUnion("decision", [
  z
    .object({ decision: z.literal("dismiss"), reason: z.enum(DISMISS_REASON_CODES), note: reviewNoteSchema })
    .superRefine(noteRequiredForOther),
  z
    .object({ decision: z.literal("remove"), reason: z.enum(REVIEW_REASON_CODES), note: reviewNoteSchema })
    .superRefine(noteRequiredForOther),
]);
