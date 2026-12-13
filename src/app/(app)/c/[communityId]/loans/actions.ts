"use server";

import { refresh } from "next/cache";
import { COMMUNITIES_PATH } from "@/lib/auth/routes";
import { parseLoanActionInput } from "@/lib/validation/loan";
import { parseReviewLoanRequest } from "@/lib/validation/loan-request";
import { parseRateLoanInput } from "@/lib/validation/rating";
import { getCommunityAccess } from "@/server/auth/community-access";
import { cancelLoanRequest, transitionLoan, type LoanTransitionAction } from "@/server/dal/loans";
import { rateLoan } from "@/server/dal/ratings";

/** The result shown by a loan's pickup, return or cancel button. */
export type LoanActionState = { status: "idle" } | { status: "error"; message: string } | { status: "done" };

const LOAN_ACTION_FAILED: LoanActionState = {
  status: "error",
  message: "We couldn't update that loan. Refresh the page and try again.",
};

const CANCEL_REQUEST_FAILED: LoanActionState = {
  status: "error",
  message: "We couldn't cancel that request. Refresh the page and try again.",
};

const RATE_LOAN_FAILED: LoanActionState = {
  status: "error",
  message: "We couldn't save your rating. Refresh the page and try again.",
};

const ALREADY_RATED: LoanActionState = { status: "error", message: "You've already rated this loan." };

/**
 * The submitted fields other than the community ID, which the guard reads, and
 * React's own `$ACTION_` fields. The strict loan schema rejects anything else.
 */
function submittedFields(formData: FormData): Record<string, FormDataEntryValue> {
  const fields: Record<string, FormDataEntryValue> = {};
  formData.forEach((value, key) => {
    if (key !== "communityId" && !key.startsWith("$ACTION_")) {
      fields[key] = value;
    }
  });
  return fields;
}

/**
 * The shared body of the loan actions (US-6 AC1). Server Actions are public
 * POST endpoints, so each one checks everything itself:
 * 1. Session and membership through the US-1 guard, outside any try/catch so
 *    its sign-in redirect propagates. Only `communityId` is read for it.
 * 2. The rest of the form must be exactly a valid `loanId`. The actor, status
 *    and dates come from the session and the database.
 * 3. The data layer locks the loan, re-checks participation and membership,
 *    and asks the lifecycle whether this participant may act.
 * Every failure, including thrown errors, gets one generic message.
 * `refresh()` runs once, only after the loan changed.
 */
async function runLoanAction(action: LoanTransitionAction, formData: FormData): Promise<LoanActionState> {
  const { user, access } = await getCommunityAccess({
    params: { communityId: formData.get("communityId") },
    level: "member",
    callbackPath: COMMUNITIES_PATH,
  });
  if (access.decision !== "allow") {
    return LOAN_ACTION_FAILED;
  }

  const input = parseLoanActionInput(submittedFields(formData));
  if (!input) {
    return LOAN_ACTION_FAILED;
  }

  let result: Awaited<ReturnType<typeof transitionLoan>>;
  try {
    result = await transitionLoan({ id: user.id }, { communityId: access.communityId, loanId: input.loanId, action });
  } catch {
    return LOAN_ACTION_FAILED;
  }
  if (result !== "ok") {
    return LOAN_ACTION_FAILED;
  }

  refresh();
  return { status: "done" };
}

/** The lender confirms the borrower picked the item up. */
export async function confirmPickupAction(_previousState: LoanActionState, formData: FormData): Promise<LoanActionState> {
  return runLoanAction("confirmPickup", formData);
}

/** The lender confirms the item came back. */
export async function confirmReturnAction(_previousState: LoanActionState, formData: FormData): Promise<LoanActionState> {
  return runLoanAction("confirmReturn", formData);
}

/**
 * The borrower cancels their own pending request (AC1: Requested → Cancelled).
 * The same checks as the loan actions: the guard first (its redirect
 * propagates), then exactly a valid `requestId`, then the data layer locks the
 * request and asks the lifecycle. Every failure gets one generic message.
 */
export async function cancelRequestAction(_previousState: LoanActionState, formData: FormData): Promise<LoanActionState> {
  const { user, access } = await getCommunityAccess({
    params: { communityId: formData.get("communityId") },
    level: "member",
    callbackPath: COMMUNITIES_PATH,
  });
  if (access.decision !== "allow") {
    return CANCEL_REQUEST_FAILED;
  }

  const input = parseReviewLoanRequest(submittedFields(formData));
  if (!input) {
    return CANCEL_REQUEST_FAILED;
  }

  let result: Awaited<ReturnType<typeof cancelLoanRequest>>;
  try {
    result = await cancelLoanRequest({ id: user.id }, { communityId: access.communityId, requestId: input.requestId });
  } catch {
    return CANCEL_REQUEST_FAILED;
  }
  if (result !== "ok") {
    return CANCEL_REQUEST_FAILED;
  }

  refresh();
  return { status: "done" };
}

/** The borrower cancels an approved loan, freeing its dates. */
export async function cancelLoanAction(_previousState: LoanActionState, formData: FormData): Promise<LoanActionState> {
  return runLoanAction("cancel", formData);
}

/**
 * A participant rates the other person on a returned loan (US-7 #20 AC1).
 * The same checks as the loan actions: the guard first (its redirect
 * propagates), then exactly a valid `loanId` and a 1–5 `score`, then the data
 * layer checks participation, membership and the loan's state, and the
 * database refuses a second rating. The rater and the person rated come from
 * the session and the loan, never from the form. Only a repeat rating gets its
 * own message; every other failure gets one generic message.
 */
export async function rateLoanAction(_previousState: LoanActionState, formData: FormData): Promise<LoanActionState> {
  const { user, access } = await getCommunityAccess({
    params: { communityId: formData.get("communityId") },
    level: "member",
    callbackPath: COMMUNITIES_PATH,
  });
  if (access.decision !== "allow") {
    return RATE_LOAN_FAILED;
  }

  const input = parseRateLoanInput(submittedFields(formData));
  if (!input) {
    return RATE_LOAN_FAILED;
  }

  let result: Awaited<ReturnType<typeof rateLoan>>;
  try {
    result = await rateLoan({ id: user.id }, { communityId: access.communityId, ...input });
  } catch {
    return RATE_LOAN_FAILED;
  }
  if (result === "already_rated") {
    return ALREADY_RATED;
  }
  if (result !== "ok") {
    return RATE_LOAN_FAILED;
  }

  refresh();
  return { status: "done" };
}
