"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { COMMUNITIES_PATH } from "@/lib/auth/routes";
import { reviewDecisionSchema } from "@/lib/items/review-reasons";
import { getCommunityAccess } from "@/server/auth/community-access";
import { reviewListing } from "@/server/dal/listing-review";

/** The result shown after an admin approves or rejects a listing. */
export type ReviewListingState =
  | { status: "idle" }
  | { status: "error"; message: string }
  | { status: "done"; decision: "approve" | "reject" };

const REVIEW_FAILED_MESSAGE = "We couldn't save that decision. Refresh the page and try again.";
const REVIEW_INVALID_MESSAGE = "Choose a reason, and add a note of up to 500 characters (required for Other).";

/** The listing being decided; same id format as the new-listing draftId. */
const itemIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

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

  const itemId = itemIdSchema.safeParse(formData.get("itemId"));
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
