"use client";

import { useActionState, type ReactElement } from "react";
import { requestLoanAction, type RequestLoanState } from "@/app/(app)/c/[communityId]/loan-requests/actions";

const INITIAL_STATE: RequestLoanState = { status: "idle" };

const inputClass =
  "w-full rounded-xl border border-black/15 bg-white px-3 py-2 text-sm text-zinc-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 aria-invalid:border-red-600 dark:border-white/20 dark:bg-zinc-900 dark:text-zinc-100";
const buttonClass =
  "h-10 self-start rounded-full bg-emerald-700 px-5 text-sm font-medium text-white transition-colors hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:opacity-60";

/**
 * The borrower's "Request to borrow" form. It submits only the community and
 * item IDs and the two dates; who is asking, and whether they may, is decided
 * on the server (`requestLoanAction`).
 *
 * `today` (UTC, from the server) is the date pickers' minimum. That's a
 * convenience only: the server validates the dates again.
 */
export function RequestLoanForm({
  communityId,
  itemId,
  today,
}: {
  communityId: string;
  itemId: string;
  today: string;
}): ReactElement {
  const [state, formAction, pending] = useActionState(requestLoanAction, INITIAL_STATE);
  const fieldErrors = state.status === "error" ? (state.fieldErrors ?? {}) : {};

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <input type="hidden" name="communityId" value={communityId} />
      <input type="hidden" name="itemId" value={itemId} />

      <p className="text-xs text-zinc-600 dark:text-zinc-400">
        <span aria-hidden="true">*</span> Required
      </p>

      {state.status === "error" ? (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {state.message}
        </p>
      ) : null}
      {state.status === "requested" ? (
        <p role="status" className="text-sm text-emerald-700 dark:text-emerald-400">
          Request sent. The lender will review it.
        </p>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <DateField id="request-start-date" name="startDate" label="Start date" min={today} error={fieldErrors.startDate} />
        <DateField id="request-end-date" name="endDate" label="End date" min={today} error={fieldErrors.endDate} />
      </div>

      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Sending…" : "Request to borrow"}
      </button>
    </form>
  );
}

function DateField({
  id,
  name,
  label,
  min,
  error,
}: {
  id: string;
  name: "startDate" | "endDate";
  label: string;
  min: string;
  error: string | undefined;
}): ReactElement {
  const errorId = `${id}-error`;
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm font-medium">
        {label}{" "}
        <span aria-hidden="true" className="text-red-700 dark:text-red-400">
          *
        </span>
      </label>
      <input
        id={id}
        name={name}
        type="date"
        required
        min={min}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        className={inputClass}
      />
      {error ? (
        <p id={errorId} className="text-sm text-red-700 dark:text-red-400">
          {error}
        </p>
      ) : null}
    </div>
  );
}
