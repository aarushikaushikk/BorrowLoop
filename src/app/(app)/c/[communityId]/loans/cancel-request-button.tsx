"use client";

import { useActionState, type ReactElement } from "react";
import { cancelRequestAction, type LoanActionState } from "@/app/(app)/c/[communityId]/loans/actions";

const INITIAL: LoanActionState = { status: "idle" };

const buttonClass =
  "h-9 rounded-full border border-black/15 px-4 text-sm font-medium text-zinc-800 transition-colors hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:opacity-60 dark:border-white/20 dark:text-zinc-100 dark:hover:bg-zinc-800";

/**
 * The borrower's "Cancel request" button for one pending request. The form
 * submits only the community and request IDs; the server decides whether the
 * user may cancel. On success the page refreshes and the request disappears.
 */
export function CancelRequestButton({
  communityId,
  requestId,
  itemTitle,
}: {
  communityId: string;
  requestId: string;
  itemTitle: string;
}): ReactElement {
  const [state, formAction, pending] = useActionState(cancelRequestAction, INITIAL);

  return (
    <form action={formAction} className="flex flex-col gap-1">
      <input type="hidden" name="communityId" value={communityId} />
      <input type="hidden" name="requestId" value={requestId} />
      <button type="submit" disabled={pending} aria-label={`Cancel request: ${itemTitle}`} className={buttonClass}>
        Cancel request
      </button>
      {state.status === "error" ? (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
