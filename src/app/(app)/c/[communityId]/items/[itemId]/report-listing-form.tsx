"use client";

import { useActionState, type ReactElement } from "react";
import { reportListingAction, type ReportListingState } from "@/app/(app)/c/[communityId]/items/[itemId]/actions";
import { submitWithoutReset } from "@/lib/forms/submit-without-reset";
import { REPORT_REASON_LABELS } from "@/lib/moderation/labels";
import { MODERATION_NOTE_MAX, REPORT_REASON_CODES } from "@/lib/moderation/moderation";

const INITIAL_STATE: ReportListingState = { status: "idle" };

const fieldClass =
  "w-full rounded-xl border border-black/15 bg-white px-3 py-2 text-sm text-zinc-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 dark:border-white/20 dark:bg-zinc-900 dark:text-zinc-100";

/**
 * "Report this listing" (US-8 AC1). Sends only the community, the listing, a
 * reason and an optional note. The reporter is the signed-in user, decided on
 * the server. The reporter's identity is never shown to anyone.
 */
export function ReportListingForm({ communityId, itemId }: { communityId: string; itemId: string }): ReactElement {
  const [state, action, pending] = useActionState(reportListingAction, INITIAL_STATE);

  if (state.status === "reported") {
    return (
      <p role="status" className="text-sm text-zinc-700 dark:text-zinc-300">
        Thanks. A community admin will review your report.
      </p>
    );
  }

  return (
    <form onSubmit={submitWithoutReset(action)} className="flex flex-col gap-3">
      <input type="hidden" name="communityId" value={communityId} />
      <input type="hidden" name="itemId" value={itemId} />
      <div className="flex flex-col gap-1">
        <label htmlFor="report-reason" className="text-sm font-medium">
          Reason
        </label>
        <select id="report-reason" name="reason" required defaultValue="" className={fieldClass}>
          <option value="" disabled>
            Choose a reason
          </option>
          {REPORT_REASON_CODES.map((code) => (
            <option key={code} value={code}>
              {REPORT_REASON_LABELS[code]}
            </option>
          ))}
        </select>
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="report-note" className="text-sm font-medium">
          Note (optional; required for Other)
        </label>
        <textarea id="report-note" name="note" rows={2} maxLength={MODERATION_NOTE_MAX} className={fieldClass} />
      </div>
      {state.status === "error" ? (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {state.message}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className="h-10 self-start rounded-full border border-red-700 px-5 text-sm font-medium text-red-700 transition-colors hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700 disabled:opacity-60 dark:border-red-400 dark:text-red-400 dark:hover:bg-red-950"
      >
        Report listing
      </button>
    </form>
  );
}
