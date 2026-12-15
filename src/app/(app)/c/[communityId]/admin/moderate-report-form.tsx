"use client";

import { useActionState, type ReactElement } from "react";
import { moderateReportAction, type ModerateReportState } from "@/app/(app)/c/[communityId]/admin/actions";
import { submitWithoutReset } from "@/lib/forms/submit-without-reset";
import { REVIEW_REASON_CODES, REVIEW_REASON_LABELS } from "@/lib/items/review-reasons";
import { DISMISS_REASON_LABELS } from "@/lib/moderation/labels";
import { DISMISS_REASON_CODES, MODERATION_NOTE_MAX } from "@/lib/moderation/moderation";

const INITIAL_STATE: ModerateReportState = { status: "idle" };

const fieldClass =
  "w-full rounded-xl border border-black/15 bg-white px-3 py-2 text-sm text-zinc-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 dark:border-white/20 dark:bg-zinc-900 dark:text-zinc-100";
const dismissClass =
  "h-10 rounded-full bg-emerald-700 px-5 text-sm font-medium text-white transition-colors hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:opacity-60";
const removeClass =
  "h-10 rounded-full border border-red-700 px-5 text-sm font-medium text-red-700 transition-colors hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700 disabled:opacity-60 dark:border-red-400 dark:text-red-400 dark:hover:bg-red-950";

/**
 * Dismiss or remove one reported listing (US-8 AC3). The form sends only the
 * community, the report, a reason and a note; the clicked button adds
 * `decision`. The admin, the new statuses and the access check are decided on
 * the server. Dismiss reasons and remove reasons are separate lists, so each
 * button submits its own reason field.
 */
export function ModerateReportForm({
  communityId,
  reportId,
  title,
}: {
  communityId: string;
  reportId: string;
  title: string;
}): ReactElement {
  const [state, action, pending] = useActionState(moderateReportAction, INITIAL_STATE);
  const errorId = `moderate-error-${reportId}`;

  return (
    <form
      onSubmit={submitWithoutReset(action)}
      className="flex flex-col gap-3"
      aria-describedby={state.status === "error" ? errorId : undefined}
    >
      <input type="hidden" name="communityId" value={communityId} />
      <input type="hidden" name="reportId" value={reportId} />

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <label htmlFor={`reason-${reportId}`} className="text-sm font-medium">
            Reason for your decision
          </label>
          <select id={`reason-${reportId}`} name="reason" defaultValue="" className={fieldClass}>
            <option value="">Choose a reason</option>
            <optgroup label="If dismissing">
              {DISMISS_REASON_CODES.filter((code) => code !== "OTHER").map((code) => (
                <option key={`d-${code}`} value={code}>
                  {DISMISS_REASON_LABELS[code]}
                </option>
              ))}
            </optgroup>
            <optgroup label="If removing">
              {REVIEW_REASON_CODES.filter((code) => code !== "OTHER").map((code) => (
                <option key={`r-${code}`} value={code}>
                  {REVIEW_REASON_LABELS[code]}
                </option>
              ))}
            </optgroup>
            <option value="OTHER">Other (note required)</option>
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`note-${reportId}`} className="text-sm font-medium">
            Note to the lender (optional; required for Other)
          </label>
          <textarea id={`note-${reportId}`} name="note" rows={2} maxLength={MODERATION_NOTE_MAX} className={fieldClass} />
        </div>
      </div>

      {state.status === "error" ? (
        <p id={errorId} role="alert" className="text-sm text-red-700 dark:text-red-400">
          {state.message}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-3">
        <button type="submit" name="decision" value="dismiss" disabled={pending} aria-label={`Dismiss report on ${title}`} className={dismissClass}>
          Dismiss report
        </button>
        <button type="submit" name="decision" value="remove" disabled={pending} aria-label={`Remove ${title}`} className={removeClass}>
          Remove listing
        </button>
      </div>
    </form>
  );
}
