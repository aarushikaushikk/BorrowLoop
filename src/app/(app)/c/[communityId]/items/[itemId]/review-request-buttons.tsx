"use client";

import { useActionState, type ReactElement } from "react";
import {
  approveLoanRequestAction,
  declineLoanRequestAction,
  type ApproveLoanRequestState,
  type DeclineLoanRequestState,
} from "@/app/(app)/c/[communityId]/loan-requests/actions";

const APPROVE_INITIAL: ApproveLoanRequestState = { status: "idle" };
const DECLINE_INITIAL: DeclineLoanRequestState = { status: "idle" };

const approveClass =
  "h-9 rounded-full bg-emerald-700 px-4 text-sm font-medium text-white transition-colors hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:opacity-60";
const declineClass =
  "h-9 rounded-full border border-black/15 px-4 text-sm font-medium text-zinc-800 transition-colors hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:opacity-60 dark:border-white/20 dark:text-zinc-100 dark:hover:bg-zinc-800";

/**
 * The lender's Approve and Decline buttons for one pending request. Each form
 * submits only the community and request IDs; whether the user may act, and
 * whether the dates are still free, is decided on the server.
 *
 * Both buttons are disabled while either action is pending, so one request
 * can't be approved and declined at once from this page. On success the page
 * refreshes and the request leaves the pending list.
 */
export function ReviewRequestButtons({
  communityId,
  requestId,
  requestLabel,
}: {
  communityId: string;
  requestId: string;
  requestLabel: string;
}): ReactElement {
  const [approveState, approveAction, approving] = useActionState(approveLoanRequestAction, APPROVE_INITIAL);
  const [declineState, declineAction, declining] = useActionState(declineLoanRequestAction, DECLINE_INITIAL);
  const busy = approving || declining;

  return (
    <div className="flex flex-col items-start gap-2">
      <div className="flex flex-wrap gap-2">
        <form action={approveAction}>
          <input type="hidden" name="communityId" value={communityId} />
          <input type="hidden" name="requestId" value={requestId} />
          <button type="submit" disabled={busy} className={approveClass}>
            {approving ? "Approving…" : "Approve"}
            <span className="sr-only">{` request ${requestLabel}`}</span>
          </button>
        </form>
        <form action={declineAction}>
          <input type="hidden" name="communityId" value={communityId} />
          <input type="hidden" name="requestId" value={requestId} />
          <button type="submit" disabled={busy} className={declineClass}>
            {declining ? "Declining…" : "Decline"}
            <span className="sr-only">{` request ${requestLabel}`}</span>
          </button>
        </form>
      </div>
      {approveState.status === "error" ? (
        <p role="alert" className="text-xs text-red-700 dark:text-red-400">
          {approveState.message}
        </p>
      ) : null}
      {declineState.status === "error" ? (
        <p role="alert" className="text-xs text-red-700 dark:text-red-400">
          {declineState.message}
        </p>
      ) : null}
    </div>
  );
}
