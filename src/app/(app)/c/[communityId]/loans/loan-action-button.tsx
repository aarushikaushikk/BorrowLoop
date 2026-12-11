"use client";

import { useActionState, type ReactElement } from "react";
import {
  cancelLoanAction,
  confirmPickupAction,
  confirmReturnAction,
  type LoanActionState,
} from "@/app/(app)/c/[communityId]/loans/actions";
import type { LoanTransitionAction } from "@/server/dal/loans";

const INITIAL: LoanActionState = { status: "idle" };

const BUTTONS = {
  confirmPickup: { run: confirmPickupAction, label: "Confirm pickup", primary: true },
  confirmReturn: { run: confirmReturnAction, label: "Confirm return", primary: true },
  cancel: { run: cancelLoanAction, label: "Cancel loan", primary: false },
} as const satisfies Record<LoanTransitionAction, unknown>;

const primaryClass =
  "h-9 rounded-full bg-emerald-700 px-4 text-sm font-medium text-white transition-colors hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:opacity-60";
const secondaryClass =
  "h-9 rounded-full border border-black/15 px-4 text-sm font-medium text-zinc-800 transition-colors hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:opacity-60 dark:border-white/20 dark:text-zinc-100 dark:hover:bg-zinc-800";

/**
 * One pickup, return or cancel button for a loan. The form submits only the
 * community and loan IDs; whether the user may act is decided on the server.
 * On success the page refreshes and the loan shows its new state.
 */
export function LoanActionButton({
  communityId,
  loanId,
  action,
  itemTitle,
}: {
  communityId: string;
  loanId: string;
  action: LoanTransitionAction;
  itemTitle: string;
}): ReactElement {
  const button = BUTTONS[action];
  const [state, formAction, pending] = useActionState(button.run, INITIAL);

  return (
    <form action={formAction} className="flex flex-col gap-1">
      <input type="hidden" name="communityId" value={communityId} />
      <input type="hidden" name="loanId" value={loanId} />
      <button
        type="submit"
        disabled={pending}
        aria-label={`${button.label}: ${itemTitle}`}
        className={button.primary ? primaryClass : secondaryClass}
      >
        {button.label}
      </button>
      {state.status === "error" ? (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
