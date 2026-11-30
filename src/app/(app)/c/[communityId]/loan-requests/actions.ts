"use server";

import { refresh } from "next/cache";
import { COMMUNITIES_PATH } from "@/lib/auth/routes";
import { todayUtc, toDbDate } from "@/lib/dates/calendar-date";
import { itemIdSchema } from "@/lib/validation/availability";
import { parseLoanRequestDates, parseReviewLoanRequest, type LoanRequestField } from "@/lib/validation/loan-request";
import { getCommunityAccess } from "@/server/auth/community-access";
import { approveLoanRequest, createLoanRequest, declineLoanRequest } from "@/server/dal/loan-requests";
import { incompleteNoopLoanRequestNotifier } from "@/server/notifications/loan-request-notifier";

/** The result shown by a pending request's "Approve" button. */
export type ApproveLoanRequestState =
  | { status: "idle" }
  | { status: "error"; message: string }
  | { status: "approved" };

/** The result shown by a pending request's "Decline" button. */
export type DeclineLoanRequestState =
  | { status: "idle" }
  | { status: "error"; message: string }
  | { status: "declined" };

/** The result shown by the borrower's "Request to borrow" form. */
export type RequestLoanState =
  | { status: "idle" }
  | { status: "error"; message: string; fieldErrors?: Partial<Record<LoanRequestField, string>> }
  | { status: "requested" };

const REQUEST_FAILED_MESSAGE = "We couldn't send that request. Refresh the page and try again.";
const REQUEST_OWN_ITEM_MESSAGE = "You can't borrow your own item.";
const REQUEST_UNAVAILABLE_MESSAGE = "Those dates aren't available. Choose different dates.";
const FIX_FIELDS_MESSAGE = "Please fix the highlighted fields.";

/**
 * Sends a loan request from the signed-in member for an item in their
 * community (US-5 AC1, AC4).
 *
 * Server Actions are public POST endpoints, so this checks everything itself:
 * 1. Session and membership through the US-1 guard, outside any try/catch so
 *    its sign-in redirect propagates. Only `communityId` is read for it.
 * 2. `itemId` (US-3's schema) and the two dates are validated, against today's
 *    UTC date. No other field is read: the borrower is the session user and
 *    the community is the one the guard authorized.
 * 3. The data layer locks the item, re-checks membership and availability in
 *    one transaction, and refuses the owner's own item.
 * Own-item and unavailable dates get their own messages; everything else,
 * including thrown errors, gets one generic message. `refresh()` runs once,
 * only after the request is created. Nobody is notified (no delivery exists).
 */
export async function requestLoanAction(_previousState: RequestLoanState, formData: FormData): Promise<RequestLoanState> {
  const { user, access } = await getCommunityAccess({
    params: { communityId: formData.get("communityId") },
    level: "member",
    callbackPath: COMMUNITIES_PATH,
  });
  if (access.decision !== "allow") {
    return { status: "error", message: REQUEST_FAILED_MESSAGE };
  }

  const itemId = itemIdSchema.safeParse(formData.get("itemId"));
  if (!itemId.success) {
    return { status: "error", message: REQUEST_FAILED_MESSAGE };
  }

  const dates = parseLoanRequestDates(
    { startDate: formData.get("startDate"), endDate: formData.get("endDate") },
    todayUtc(new Date()),
  );
  if (!dates.ok) {
    return { status: "error", message: FIX_FIELDS_MESSAGE, fieldErrors: dates.fieldErrors };
  }

  let result: Awaited<ReturnType<typeof createLoanRequest>>;
  try {
    result = await createLoanRequest(
      { id: user.id },
      {
        communityId: access.communityId,
        itemId: itemId.data,
        range: { startDate: toDbDate(dates.value.startDate), endDate: toDbDate(dates.value.endDate) },
      },
    );
  } catch {
    return { status: "error", message: REQUEST_FAILED_MESSAGE };
  }
  if (result === "own_item") {
    return { status: "error", message: REQUEST_OWN_ITEM_MESSAGE };
  }
  if (result === "unavailable") {
    return { status: "error", message: REQUEST_UNAVAILABLE_MESSAGE };
  }
  if (result === "not_found") {
    return { status: "error", message: REQUEST_FAILED_MESSAGE };
  }

  refresh();
  return { status: "requested" };
}

const APPROVE_FAILED_MESSAGE = "We couldn't approve that request. Refresh the page and try again.";
const APPROVE_UNAVAILABLE_MESSAGE = "Those dates are no longer available, so this request can't be approved.";
const DECLINE_FAILED_MESSAGE = "We couldn't decline that request. Refresh the page and try again.";

/**
 * The checks both review actions share. Server Actions are public POST
 * endpoints, so each one checks everything itself:
 * 1. Session and membership through the US-1 guard (`getCommunityAccess`),
 *    outside any try/catch so its sign-in redirect propagates. Only
 *    `communityId` is read from the form for it.
 * 2. `requestId` is validated strictly. No other field is read: the lender is
 *    the session user, the community is the one the guard authorized, and the
 *    borrower, dates and status come from the database.
 * Returns `null` when the caller should answer with its generic error.
 */
async function authorizeReview(
  formData: FormData,
): Promise<{ user: { id: string }; input: { communityId: string; requestId: string } } | null> {
  const { user, access } = await getCommunityAccess({
    params: { communityId: formData.get("communityId") },
    level: "member",
    callbackPath: COMMUNITIES_PATH,
  });
  if (access.decision !== "allow") {
    return null;
  }

  const review = parseReviewLoanRequest({ requestId: formData.get("requestId") });
  if (!review) {
    return null;
  }
  return { user: { id: user.id }, input: { communityId: access.communityId, requestId: review.requestId } };
}

/**
 * Approves a pending request on the signed-in lender's own item (US-5 AC2).
 *
 * After `authorizeReview`, the data layer locks and re-checks ownership,
 * membership, the request's status and availability in one transaction.
 * "Unavailable" gets its own message; every other failure, including thrown
 * errors, gets one generic message with no internal details. `refresh()` runs
 * once, only after a successful approval.
 */
export async function approveLoanRequestAction(
  _previousState: ApproveLoanRequestState,
  formData: FormData,
): Promise<ApproveLoanRequestState> {
  const authorized = await authorizeReview(formData);
  if (!authorized) {
    return { status: "error", message: APPROVE_FAILED_MESSAGE };
  }

  let result: Awaited<ReturnType<typeof approveLoanRequest>>;
  try {
    result = await approveLoanRequest(authorized.user, authorized.input);
  } catch {
    return { status: "error", message: APPROVE_FAILED_MESSAGE };
  }
  if (result === "unavailable") {
    return { status: "error", message: APPROVE_UNAVAILABLE_MESSAGE };
  }
  if (result !== "approved") {
    return { status: "error", message: APPROVE_FAILED_MESSAGE };
  }

  refresh();
  return { status: "approved" };
}

/**
 * Declines a pending request on the signed-in lender's own item (US-5 AC3:
 * no loan is created, so the dates stay open).
 *
 * The notifier is chosen here on the server, never from the form. Today that
 * is `incompleteNoopLoanRequestNotifier`, which delivers nothing: borrower
 * notification (AC3) is NOT implemented until the notification design
 * decision (D16) and its schema change land. Failures, including a notifier
 * error that rolls the decline back, get one generic message. `refresh()`
 * runs once, only after a successful decline.
 */
export async function declineLoanRequestAction(
  _previousState: DeclineLoanRequestState,
  formData: FormData,
): Promise<DeclineLoanRequestState> {
  const authorized = await authorizeReview(formData);
  if (!authorized) {
    return { status: "error", message: DECLINE_FAILED_MESSAGE };
  }

  let result: Awaited<ReturnType<typeof declineLoanRequest>>;
  try {
    result = await declineLoanRequest(authorized.user, authorized.input, incompleteNoopLoanRequestNotifier);
  } catch {
    return { status: "error", message: DECLINE_FAILED_MESSAGE };
  }
  if (result !== "declined") {
    return { status: "error", message: DECLINE_FAILED_MESSAGE };
  }

  refresh();
  return { status: "declined" };
}
