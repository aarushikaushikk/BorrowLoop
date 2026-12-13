"use server";

import { refresh } from "next/cache";
import { COMMUNITIES_PATH } from "@/lib/auth/routes";
import { todayUtc, toDbDate } from "@/lib/dates/calendar-date";
import { parseOpenRequestId, parseOpenRequestInput, type OpenRequestField } from "@/lib/validation/search";
import { getCommunityAccess } from "@/server/auth/community-access";
import { closeOpenRequest, createOpenRequest } from "@/server/dal/open-requests";

// US-4 AC3 (#10): posting and closing open requests.

/** The result shown by the "Post an open request" form. */
export type PostOpenRequestState =
  | { status: "idle" }
  | { status: "error"; message: string; fieldErrors?: Partial<Record<OpenRequestField, string>> }
  | { status: "posted" };

/** The result shown by an open request's "Close" button. */
export type CloseOpenRequestState = { status: "idle" } | { status: "error"; message: string } | { status: "closed" };

const POST_FAILED_MESSAGE = "We couldn't post that request. Refresh the page and try again.";
const CLOSE_FAILED_MESSAGE = "We couldn't close that request. Refresh the page and try again.";
const FIX_FIELDS_MESSAGE = "Please fix the highlighted fields.";

/**
 * Posts an open request from the signed-in member, and notifies the other
 * members of their community (US-4 AC3).
 *
 * Server Actions are public POST endpoints, so this checks everything itself:
 * 1. Session and membership through the US-1 guard, outside any try/catch so
 *    its sign-in redirect propagates. Only `communityId` is read for it.
 * 2. Only the description and the two dates are read and validated. The
 *    requester is the session user and the community is the one the guard
 *    authorized; any other field is never read.
 * 3. The data layer re-checks membership and writes the request and the
 *    notifications in one transaction.
 * Every failure, including thrown errors, gets one generic message.
 * `refresh()` runs once, only after the request is posted.
 */
export async function postOpenRequestAction(
  _previousState: PostOpenRequestState,
  formData: FormData,
): Promise<PostOpenRequestState> {
  const { user, access } = await getCommunityAccess({
    params: { communityId: formData.get("communityId") },
    level: "member",
    callbackPath: COMMUNITIES_PATH,
  });
  if (access.decision !== "allow") {
    return { status: "error", message: POST_FAILED_MESSAGE };
  }

  const parsed = parseOpenRequestInput(
    {
      description: formData.get("description"),
      startDate: formData.get("startDate"),
      endDate: formData.get("endDate"),
    },
    todayUtc(new Date()),
  );
  if (!parsed.ok) {
    return { status: "error", message: FIX_FIELDS_MESSAGE, fieldErrors: parsed.fieldErrors };
  }
  const { description, startDate, endDate } = parsed.value;

  let result: Awaited<ReturnType<typeof createOpenRequest>>;
  try {
    result = await createOpenRequest(
      { id: user.id },
      {
        communityId: access.communityId,
        description,
        range: startDate && endDate ? { startDate: toDbDate(startDate), endDate: toDbDate(endDate) } : null,
      },
    );
  } catch {
    return { status: "error", message: POST_FAILED_MESSAGE };
  }
  if (result === "not_found") {
    return { status: "error", message: POST_FAILED_MESSAGE };
  }

  refresh();
  return { status: "posted" };
}

/**
 * Closes the signed-in member's own open request. After the US-1 guard (whose
 * redirect propagates), only `openRequestId` is read; the data layer matches
 * it only when the session user posted it and is still a member. Every
 * failure gets one generic message. `refresh()` runs only after a close.
 */
export async function closeOpenRequestAction(
  _previousState: CloseOpenRequestState,
  formData: FormData,
): Promise<CloseOpenRequestState> {
  const { user, access } = await getCommunityAccess({
    params: { communityId: formData.get("communityId") },
    level: "member",
    callbackPath: COMMUNITIES_PATH,
  });
  if (access.decision !== "allow") {
    return { status: "error", message: CLOSE_FAILED_MESSAGE };
  }

  const openRequestId = parseOpenRequestId(formData.get("openRequestId"));
  if (!openRequestId) {
    return { status: "error", message: CLOSE_FAILED_MESSAGE };
  }

  let result: Awaited<ReturnType<typeof closeOpenRequest>>;
  try {
    result = await closeOpenRequest({ id: user.id }, { communityId: access.communityId, openRequestId });
  } catch {
    return { status: "error", message: CLOSE_FAILED_MESSAGE };
  }
  if (result !== "closed") {
    return { status: "error", message: CLOSE_FAILED_MESSAGE };
  }

  refresh();
  return { status: "closed" };
}
