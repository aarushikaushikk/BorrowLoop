// Display labels for report and moderation reason codes (US-8, #21). Client-safe.

import { REVIEW_REASON_LABELS } from "@/lib/items/review-reasons";
import type { DismissReasonCode, ReportReasonCode } from "@/lib/moderation/moderation";

/** What a member sees when choosing why they're reporting a listing. */
export const REPORT_REASON_LABELS = {
  WEAPON: "Weapon",
  DRUGS: "Drugs",
  ALCOHOL_TOBACCO: "Alcohol or tobacco",
  PRESCRIPTION_MEDS: "Prescription medication",
  HAZARDOUS: "Hazardous item",
  ADULT: "Adult content",
  ID_DOCUMENTS: "ID or personal documents",
  MISLEADING: "Misleading or inaccurate listing",
  OTHER: "Other",
} as const satisfies Record<ReportReasonCode, string>;

/** Admin-facing label for each dismissal reason. */
export const DISMISS_REASON_LABELS = {
  NO_VIOLATION: "No violation found",
  DUPLICATE: "Duplicate report",
  OTHER: "Other",
} as const satisfies Record<DismissReasonCode, string>;

/** Label for a stored decision reason (a removal reason, or a dismissal reason), or the raw code's fallback. */
export function moderationReasonLabel(reason: string): string {
  if (Object.hasOwn(REVIEW_REASON_LABELS, reason)) {
    return REVIEW_REASON_LABELS[reason as keyof typeof REVIEW_REASON_LABELS];
  }
  if (Object.hasOwn(DISMISS_REASON_LABELS, reason)) {
    return DISMISS_REASON_LABELS[reason as keyof typeof DISMISS_REASON_LABELS];
  }
  return "Not specified";
}

/** Label for a stored report reason, or a fallback for unknown codes. */
export function reportReasonLabel(reason: string): string {
  return Object.hasOwn(REPORT_REASON_LABELS, reason) ? REPORT_REASON_LABELS[reason as ReportReasonCode] : "Not specified";
}
