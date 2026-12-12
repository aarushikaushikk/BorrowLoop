"use client";

import { useActionState, type ReactElement } from "react";
import { postOpenRequestAction, type PostOpenRequestState } from "@/app/(app)/c/[communityId]/search/actions";
import { submitWithoutReset } from "@/lib/forms/submit-without-reset";
import { OPEN_REQUEST_DESCRIPTION_MAX } from "@/lib/validation/search";

const INITIAL_STATE: PostOpenRequestState = { status: "idle" };

const inputClass =
  "w-full rounded-xl border border-black/15 bg-white px-3 py-2 text-sm text-zinc-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 aria-invalid:border-red-600 dark:border-white/20 dark:bg-zinc-900 dark:text-zinc-100";
const buttonClass =
  "h-10 self-start rounded-full bg-emerald-700 px-5 text-sm font-medium text-white transition-colors hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:opacity-60";

export type OpenRequestFormProps = {
  communityId: string;
  /** Filled in from the search text. */
  defaultDescription: string;
  /** Filled in from the searched dates ("YYYY-MM-DD"), if any. */
  startDate: string | null;
  endDate: string | null;
};

/**
 * "Post an open request" when search found nothing (US-4 AC3). It submits
 * only the community ID, the description and the optional dates; who is
 * asking, and who is told, is decided on the server.
 */
export function OpenRequestForm({
  communityId,
  defaultDescription,
  startDate,
  endDate,
}: OpenRequestFormProps): ReactElement {
  const [state, formAction, pending] = useActionState(postOpenRequestAction, INITIAL_STATE);
  const fieldErrors = state.status === "error" ? (state.fieldErrors ?? {}) : {};

  if (state.status === "posted") {
    return (
      <p role="status" className="text-sm text-emerald-700 dark:text-emerald-400">
        Posted. Members of this community have been told what you&apos;re looking for.
      </p>
    );
  }

  return (
    <form onSubmit={submitWithoutReset(formAction)} className="flex flex-col gap-4">
      <input type="hidden" name="communityId" value={communityId} />

      {state.status === "error" ? (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {state.message}
        </p>
      ) : null}

      <Field id="open-request-description" label="What are you looking for?" error={fieldErrors.description}>
        {(describedBy) => (
          <textarea
            id="open-request-description"
            name="description"
            required
            rows={3}
            maxLength={OPEN_REQUEST_DESCRIPTION_MAX}
            defaultValue={defaultDescription}
            aria-invalid={fieldErrors.description ? true : undefined}
            aria-describedby={describedBy}
            className={inputClass}
          />
        )}
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="open-request-start" label="From (optional)" error={fieldErrors.startDate}>
          {(describedBy) => (
            <input
              id="open-request-start"
              name="startDate"
              type="date"
              defaultValue={startDate ?? ""}
              aria-invalid={fieldErrors.startDate ? true : undefined}
              aria-describedby={describedBy}
              className={inputClass}
            />
          )}
        </Field>
        <Field id="open-request-end" label="To (optional)" error={fieldErrors.endDate}>
          {(describedBy) => (
            <input
              id="open-request-end"
              name="endDate"
              type="date"
              defaultValue={endDate ?? ""}
              aria-invalid={fieldErrors.endDate ? true : undefined}
              aria-describedby={describedBy}
              className={inputClass}
            />
          )}
        </Field>
      </div>

      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Posting…" : "Post an open request"}
      </button>
    </form>
  );
}

function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error: string | undefined;
  children: (describedBy: string | undefined) => ReactElement;
}): ReactElement {
  const errorId = `${id}-error`;
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {children(error ? errorId : undefined)}
      {error ? (
        <p id={errorId} className="text-sm text-red-700 dark:text-red-400">
          {error}
        </p>
      ) : null}
    </div>
  );
}
