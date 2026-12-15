// Admin review of new listings (US-2): the fixed rejection reasons and the
// decision schema. Client-safe: no secrets or server-only imports.

import { z } from "zod";
import { normalizeLineBreaks } from "@/lib/validation/listing";

/**
 * The fixed rejection reason codes, stored in Item.reviewReason. The first
 * seven are the prohibited-item categories (team decision, #7).
 */
export const REVIEW_REASON_CODES = [
  "WEAPON", // including replicas and ammunition
  "DRUGS", // including paraphernalia
  "ALCOHOL_TOBACCO", // including vapes
  "PRESCRIPTION_MEDS",
  "HAZARDOUS",
  "ADULT",
  "ID_DOCUMENTS", // ID cards and other personal documents
  "PHOTO_UNCLEAR",
  "DETAILS_INCOMPLETE",
  "OTHER", // requires a note
] as const;

export type ReviewReasonCode = (typeof REVIEW_REASON_CODES)[number];

/**
 * A stored `Item.reviewReason` as a code from the fixed list, or null for
 * anything else (such as older codes). Shared by "My listings" and notifications.
 */
export function toReviewReason(value: string | null): ReviewReasonCode | null {
  return REVIEW_REASON_CODES.find((code) => code === value) ?? null;
}

/** Lender-facing label for each rejection reason. */
export const REVIEW_REASON_LABELS = {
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
} as const satisfies Record<ReviewReasonCode, string>;

/** Longest admin note, in characters after trimming. */
export const REVIEW_NOTE_MAX = 500;

/**
 * The admin's optional note. Line breaks are normalized and the note trimmed
 * first, so its length counts line breaks the way the browser did, and a
 * missing, empty or whitespace-only note becomes `null`. Anything that isn't a
 * string is left as is and fails the string check.
 */
export const reviewNoteSchema = z.preprocess(
  (value) => {
    if (value === undefined || value === null) return null;
    if (typeof value !== "string") return value;
    const trimmed = normalizeLineBreaks(value).trim();
    return trimmed === "" ? null : trimmed;
  },
  z.string().max(REVIEW_NOTE_MAX).nullable(),
);

/**
 * Validates an admin's review decision from untrusted form input.
 *
 * - `approve` carries nothing else.
 * - `reject` needs a reason from the fixed list and takes an optional note,
 *   at most REVIEW_NOTE_MAX characters after trimming.
 * - A note is required when the reason is OTHER. The check runs after
 *   trimming, so a note of only spaces fails as "note required" on the `note`
 *   field instead of being saved as empty.
 */
export const reviewDecisionSchema = z.discriminatedUnion("decision", [
  z.object({ decision: z.literal("approve") }),
  z
    .object({
      decision: z.literal("reject"),
      reason: z.enum(REVIEW_REASON_CODES),
      note: reviewNoteSchema,
    })
    .superRefine((value, ctx) => {
      if (value.reason === "OTHER" && value.note === null) {
        ctx.addIssue({ code: "custom", path: ["note"], message: "A note is required when the reason is Other." });
      }
    }),
]);

/** An admin's validated decision on a listing awaiting review. */
export type ReviewDecision = z.infer<typeof reviewDecisionSchema>;
