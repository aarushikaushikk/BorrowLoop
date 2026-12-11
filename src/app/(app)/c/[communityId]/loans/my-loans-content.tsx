import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import type { ReactElement } from "react";
import { LoanActionButton } from "@/app/(app)/c/[communityId]/loans/loan-action-button";
import { communityPathFor } from "@/lib/auth/routes";
import { formatDateRange, fromDbDate } from "@/lib/dates/calendar-date";
import { getCommunityAccess } from "@/server/auth/community-access";
import { listMyLoans, type LoanTransitionAction, type MyLoan } from "@/server/dal/loans";
import { decideLoanTransition } from "@/server/domain/loan-lifecycle";

const STATE_LABELS: Record<MyLoan["state"], string> = {
  APPROVED: "Approved",
  PICKED_UP: "Picked up",
  RETURNED: "Returned",
  CANCELLED: "Cancelled",
};

const STATE_BADGE_CLASSES: Record<MyLoan["state"], string> = {
  APPROVED: "bg-sky-100 text-sky-900 dark:bg-sky-900/50 dark:text-sky-100",
  PICKED_UP: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200",
  RETURNED: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
  CANCELLED: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
};

const ACTIONS: readonly LoanTransitionAction[] = ["confirmPickup", "confirmReturn", "cancel"];

const linkClass =
  "font-medium text-emerald-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 dark:text-emerald-400";

/**
 * The member-only part of /c/[communityId]/loans (US-6): the session user's
 * loans in this community, as lender or borrower.
 *
 * 1. `getCommunityAccess` resolves the user from the session (or redirects to
 *    sign-in), validates the route params, and checks membership. Anything but
 *    "allow" renders not-found.
 * 2. Only then are loans read, for the session user and the validated
 *    community, by a query that scopes participation and membership itself.
 *
 * Each loan offers only the actions the lifecycle allows this user (AC1); the
 * server re-checks them. Overdue loans are marked for both sides (AC3).
 * Titles and names render as plain text. Per-user data on every request (no
 * "use cache"), so it must sit inside `<Suspense>`.
 */
export async function MyLoansContent({ params }: { params: Promise<unknown> }): Promise<ReactElement> {
  // Request time only: the session check (Auth.js) generates random values,
  // which Cache Components doesn't allow during prerendering.
  await connection();
  const routeParams = await params;
  const { user, access } = await getCommunityAccess({
    params: routeParams,
    level: "member",
    callbackPath: communityPathFor(routeParams, "/loans"),
  });
  if (access.decision !== "allow") {
    notFound();
  }

  const loans = await listMyLoans({ id: user.id }, access.communityId, new Date());

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight">My loans</h1>
      </header>

      {loans.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-black/15 p-6 text-sm text-zinc-600 dark:border-white/20 dark:text-zinc-400">
          You have no loans in this community yet.
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {loans.map((loan) => (
            <MyLoanCard key={loan.id} communityId={access.communityId} loan={loan} />
          ))}
        </ul>
      )}
    </div>
  );
}

function MyLoanCard({ communityId, loan }: { communityId: string; loan: MyLoan }): ReactElement {
  const otherParty = loan.otherPartyName ?? "a member";
  const actions = ACTIONS.filter(
    (action) => decideLoanTransition({ from: loan.state, action, actor: loan.role }).ok,
  );

  return (
    <li className="flex flex-col gap-2 rounded-2xl border border-black/10 p-4 dark:border-white/15">
      <div className="flex flex-wrap items-center gap-2">
        <Link href={`/c/${communityId}/items/${loan.item.id}`} className={linkClass}>
          {loan.item.title}
        </Link>
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATE_BADGE_CLASSES[loan.state]}`}>
          {STATE_LABELS[loan.state]}
        </span>
        {loan.overdue ? (
          <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-800 dark:bg-red-900/50 dark:text-red-200">
            Overdue
          </span>
        ) : null}
      </div>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        {loan.role === "lender" ? `Lending to ${otherParty}` : `Borrowing from ${otherParty}`} ·{" "}
        {formatDateRange(fromDbDate(loan.startDate), fromDbDate(loan.endDate))}
      </p>
      {actions.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {actions.map((action) => (
            <LoanActionButton
              key={action}
              communityId={communityId}
              loanId={loan.id}
              action={action}
              itemTitle={loan.item.title}
            />
          ))}
        </div>
      ) : null}
    </li>
  );
}
