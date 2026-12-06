"use client";

import { startTransition, useActionState, type FormEvent, type ReactElement } from "react";
import { reviewListingAction, type ReviewListingState } from "@/app/(app)/c/[communityId]/admin/actions";
import { REVIEW_NOTE_MAX, REVIEW_REASON_CODES, REVIEW_REASON_LABELS } from "@/lib/items/review-reasons";

const INITIAL_STATE: ReviewListingState = { status: "idle" };

const fieldClass =
  "w-full rounded-xl border border-black/15 bg-white px-3 py-2 text-sm text-zinc-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 dark:border-white/20 dark:bg-zinc-900 dark:text-zinc-100";
const approveClass =
  "h-10 rounded-full bg-emerald-700 px-5 text-sm font-medium text-white transition-colors hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:opacity-60";
const rejectClass =
  "h-10 rounded-full border border-red-700 px-5 text-sm font-medium text-red-700 transition-colors hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700 disabled:opacity-60 dark:border-red-400 dark:text-red-400 dark:hover:bg-red-950";

/**
 * Approve or reject one listing awaiting review.
 *
 * The form sends only the community, the listing, a reason and a note; the
 * clicked button adds `decision`. Who reviewed it, the new status and the
 * admin check are all decided on the server. The reason isn't `required`
 * here because Approve needs none; the server rejects a rejection without one.
 * After a decision the server refreshes the page, and the listing leaves the
 * queue.
 *
 * Submitted through `onSubmit` rather than `<form action>`: React resets a
 * form after every `action` call, which would wipe the admin's reason and note
 * when the server returns an error (it doesn't even restore a controlled
 * `<select>`). Without that reset the fields keep what the admin entered.
 */
export function ReviewListingForm({
  communityId,
  itemId,
  title,
}: {
  communityId: string;
  itemId: string;
  title: string;
}): ReactElement {
  const [state, action, pending] = useActionState(reviewListingAction, INITIAL_STATE);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // The clicked button supplies `decision`, as a native submission would.
    const submitter = event.nativeEvent instanceof SubmitEvent ? event.nativeEvent.submitter : null;
    const formData = new FormData(event.currentTarget, submitter);
    startTransition(() => action(formData));
  }
  const reasonId = `reason-${itemId}`;
  const noteId = `note-${itemId}`;
  const errorId = `review-error-${itemId}`;

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3" aria-describedby={state.status === "error" ? errorId : undefined}>
      <input type="hidden" name="communityId" value={communityId} />
      <input type="hidden" name="itemId" value={itemId} />

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <label htmlFor={reasonId} className="text-sm font-medium">
            Reason (if rejecting)
          </label>
          <select id={reasonId} name="reason" defaultValue="" className={fieldClass}>
            <option value="">Choose a reason</option>
            {REVIEW_REASON_CODES.map((code) => (
              <option key={code} value={code}>
                {REVIEW_REASON_LABELS[code]}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={noteId} className="text-sm font-medium">
            Note to the lender (optional; required for Other)
          </label>
          <textarea id={noteId} name="note" rows={2} maxLength={REVIEW_NOTE_MAX} className={fieldClass} />
        </div>
      </div>

      {state.status === "error" ? (
        <p id={errorId} role="alert" className="text-sm text-red-700 dark:text-red-400">
          {state.message}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-3">
        <button
          type="submit"
          name="decision"
          value="approve"
          disabled={pending}
          aria-label={`Approve ${title}`}
          className={approveClass}
        >
          Approve
        </button>
        <button
          type="submit"
          name="decision"
          value="reject"
          disabled={pending}
          aria-label={`Reject ${title}`}
          className={rejectClass}
        >
          Reject
        </button>
      </div>
    </form>
  );
}
