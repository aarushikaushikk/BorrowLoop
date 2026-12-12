"use client";

import { useActionState, useId, type ReactElement } from "react";
import { rateLoanAction, type LoanActionState } from "@/app/(app)/c/[communityId]/loans/actions";
import { submitWithoutReset } from "@/lib/forms/submit-without-reset";

const INITIAL: LoanActionState = { status: "idle" };

/** The 1–5 choices, mirrored from the server's schema (src/lib/validation/rating.ts). */
const SCORES = ["1", "2", "3", "4", "5"] as const;

const submitClass =
  "h-9 rounded-full bg-emerald-700 px-4 text-sm font-medium text-white transition-colors hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:opacity-60";

/**
 * Rate the other participant of a returned loan (US-7 #20), 1 (lowest) to 5.
 * The form submits only the community ID, the loan ID and the score; who is
 * rated, and whether the user may rate, is decided on the server. Submitted
 * without React's form reset, so a chosen score survives an error. On success
 * the page refreshes and shows the rating instead of this form.
 */
export function RateLoanForm({
  communityId,
  loanId,
  otherPartyName,
  itemTitle,
}: {
  communityId: string;
  loanId: string;
  otherPartyName: string;
  itemTitle: string;
}): ReactElement {
  const [state, action, pending] = useActionState(rateLoanAction, INITIAL);
  const errorId = useId();

  return (
    <form
      onSubmit={submitWithoutReset(action)}
      className="flex flex-col gap-2"
      aria-describedby={state.status === "error" ? errorId : undefined}
    >
      <input type="hidden" name="communityId" value={communityId} />
      <input type="hidden" name="loanId" value={loanId} />
      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium">
          Rate {otherPartyName} for {itemTitle} (1 = poor, 5 = great)
        </legend>
        <div className="flex flex-wrap items-center gap-3">
          {SCORES.map((score) => (
            <label key={score} className="flex items-center gap-1 text-sm">
              <input type="radio" name="score" value={score} required className="accent-emerald-700" />
              {score}
            </label>
          ))}
          <button type="submit" disabled={pending} className={submitClass}>
            Submit rating
          </button>
        </div>
      </fieldset>
      {state.status === "error" ? (
        <p id={errorId} role="alert" className="text-sm text-red-700 dark:text-red-400">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
