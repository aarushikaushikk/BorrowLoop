"use client";

import { useActionState, type ReactElement } from "react";
import { closeOpenRequestAction, type CloseOpenRequestState } from "@/app/(app)/c/[communityId]/search/actions";

const INITIAL: CloseOpenRequestState = { status: "idle" };

const buttonClass =
  "h-9 self-start rounded-full border border-black/15 px-4 text-sm font-medium text-zinc-800 transition-colors hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:opacity-60 dark:border-white/20 dark:text-zinc-100 dark:hover:bg-zinc-800";

/**
 * The requester's "Close" button for one of their open requests (US-4). It
 * submits only the community and request IDs; the server decides whether the
 * user may close it. On success the page refreshes and the request disappears.
 */
export function CloseOpenRequestButton({
  communityId,
  openRequestId,
}: {
  communityId: string;
  openRequestId: string;
}): ReactElement {
  const [state, formAction, pending] = useActionState(closeOpenRequestAction, INITIAL);

  return (
    <form action={formAction} className="flex flex-col gap-1">
      <input type="hidden" name="communityId" value={communityId} />
      <input type="hidden" name="openRequestId" value={openRequestId} />
      <button type="submit" disabled={pending} className={buttonClass}>
        Close request
      </button>
      {state.status === "error" ? (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
