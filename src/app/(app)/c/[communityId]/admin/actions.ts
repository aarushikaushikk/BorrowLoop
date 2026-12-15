"use server";

import { refresh } from "next/cache";
import { COMMUNITIES_PATH } from "@/lib/auth/routes";
import { reviewDecisionSchema } from "@/lib/items/review-reasons";
import { listingIdSchema } from "@/lib/validation/listing";
import { moderationDecisionSchema } from "@/lib/moderation/moderation";
import { getCommunityAccess } from "@/server/auth/community-access";
import { reviewListing } from "@/server/dal/listing-review";
import { decideReport } from "@/server/dal/reports";

/** The result shown after an admin approves or rejects a listing. */
export type ReviewListingState =
  | { status: "idle" }
  | { status: "error"; message: string }
  | { status: "done"; decision: "approve" | "reject" };

const REVIEW_FAILED_MESSAGE = "We couldn't save that decision. Refresh the page and try again.";
const REVIEW_INVALID_MESSAGE = "Choose a reason, and add a note of up to 500 characters (required for Other).";

/**
 * Records a community admin's decision on a listing awaiting review, then
 * refreshes the page so the queue shows the change.
 *
 * Server Actions are public POST endpoints, so this checks everything itself:
 * 1. Session and admin role through the US-1 guard (`getCommunityAccess`,
 *    level "admin"). Signed-out callers are redirected; only `communityId` is
 *    read from the form for it, and anyone else gets the generic error.
 * 2. Only `itemId`, `decision`, `reason` and `note` are read, and validated
 *    with Zod. A bad `itemId` comes from a hidden field, so it gets the
 *    generic error; a bad decision, reason or note gets the validation message.
 * 3. The data layer scopes the update to that community's admins and to
 *    PENDING_REVIEW, and takes the reviewer from the session. "not_found"
 *    (already decided, or no longer an admin) gets the generic error.
 * Unexpected errors return the generic message, never internal details.
 */
export async function reviewListingAction(
  _previousState: ReviewListingState,
  formData: FormData,
): Promise<ReviewListingState> {
  const { user, access } = await getCommunityAccess({
    params: { communityId: formData.get("communityId") },
    level: "admin",
    callbackPath: COMMUNITIES_PATH,
  });
  if (access.decision !== "allow") {
    return { status: "error", message: REVIEW_FAILED_MESSAGE };
  }

  const itemId = listingIdSchema.safeParse(formData.get("itemId"));
  if (!itemId.success) {
    return { status: "error", message: REVIEW_FAILED_MESSAGE };
  }

  const decision = reviewDecisionSchema.safeParse({
    decision: formData.get("decision"),
    reason: formData.get("reason"),
    note: formData.get("note"),
  });
  if (!decision.success) {
    return { status: "error", message: REVIEW_INVALID_MESSAGE };
  }

  try {
    const result = await reviewListing(
      { id: user.id },
      { communityId: access.communityId, itemId: itemId.data, decision: decision.data },
    );
    if (result === "not_found") {
      return { status: "error", message: REVIEW_FAILED_MESSAGE };
    }
  } catch {
    return { status: "error", message: REVIEW_FAILED_MESSAGE };
  }

  refresh();
  return { status: "done", decision: decision.data.decision };
}

/** The result shown after an admin dismisses or removes a reported listing. */
export type ModerateReportState =
  | { status: "idle" }
  | { status: "error"; message: string }
  | { status: "done"; decision: "dismiss" | "remove" };

const MODERATE_FAILED_MESSAGE = "We couldn't save that decision. Refresh the page and try again.";
const MODERATE_INVALID_MESSAGE = "Choose a reason, and add a note of up to 500 characters (required for Other).";

/**
 * Records a community admin's decision on an open report (US-8 AC3, AC6),
 * then refreshes the page so the queue shows the change.
 *
 * 1. Session and admin role through the US-1 guard (`getCommunityAccess`,
 *    level "admin"); forbidden and not-found callers get the generic error and
 *    nothing is read or written.
 * 2. Only `reportId`, `decision`, `reason` and `note` are read, validated with
 *    Zod. The admin always comes from the session.
 * 3. The data layer scopes the update to that community's admins and to OPEN
 *    reports, writes the append-only record and the lender's notification in
 *    one transaction. Unexpected errors return the generic message.
 */
export async function moderateReportAction(
  _previousState: ModerateReportState,
  formData: FormData,
): Promise<ModerateReportState> {
  const { user, access } = await getCommunityAccess({
    params: { communityId: formData.get("communityId") },
    level: "admin",
    callbackPath: COMMUNITIES_PATH,
  });
  if (access.decision !== "allow") {
    return { status: "error", message: MODERATE_FAILED_MESSAGE };
  }

  const reportId = listingIdSchema.safeParse(formData.get("reportId"));
  if (!reportId.success) {
    return { status: "error", message: MODERATE_FAILED_MESSAGE };
  }

  const decision = moderationDecisionSchema.safeParse({
    decision: formData.get("decision"),
    reason: formData.get("reason"),
    note: formData.get("note"),
  });
  if (!decision.success) {
    return { status: "error", message: MODERATE_INVALID_MESSAGE };
  }

  try {
    const result = await decideReport(
      { id: user.id },
      { communityId: access.communityId, reportId: reportId.data, decision: decision.data },
    );
    if (result === "not_found") {
      return { status: "error", message: MODERATE_FAILED_MESSAGE };
    }
  } catch {
    return { status: "error", message: MODERATE_FAILED_MESSAGE };
  }

  refresh();
  return { status: "done", decision: decision.data.decision };
}
