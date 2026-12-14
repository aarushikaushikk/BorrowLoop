import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import type { ReactElement } from "react";
import { ChatLink } from "@/app/(app)/c/[communityId]/loans/chat-link";
import { CancelRequestButton } from "@/app/(app)/c/[communityId]/loans/cancel-request-button";
import { communityPathFor } from "@/lib/auth/routes";
import { formatDateRange, fromDbDate } from "@/lib/dates/calendar-date";
import { getCommunityAccess } from "@/server/auth/community-access";
import { listMyPendingRequests } from "@/server/dal/loans";
import { getUnreadCounts } from "@/server/dal/messages";

const linkClass =
  "font-medium text-emerald-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 dark:text-emerald-400";

/**
 * The "Pending requests" part of /c/[communityId]/loans (US-6 AC1): the
 * borrower's own pending requests, each with a cancel control.
 *
 * Checks access exactly like `MyLoansContent` (not-found unless a member),
 * then reads only the session user's PENDING requests in the validated
 * community. Renders nothing when there are none. Titles render as plain
 * text. Per-user data on every request, so it must sit inside `<Suspense>`.
 */
export async function MyRequestsContent({ params }: { params: Promise<unknown> }): Promise<ReactElement> {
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

  const requests = await listMyPendingRequests({ id: user.id }, access.communityId);
  if (requests.length === 0) {
    return <></>;
  }

  const unreadCounts = await getUnreadCounts(
    { id: user.id },
    access.communityId,
    requests.map((request) => request.id),
  );

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl font-semibold tracking-tight">Pending requests</h2>
      <ul className="flex flex-col gap-3">
        {requests.map((request) => (
          <li key={request.id} className="flex flex-col gap-2 rounded-2xl border border-black/10 p-4 dark:border-white/15">
            <div className="flex flex-wrap items-center gap-2">
              <Link href={`/c/${access.communityId}/items/${request.item.id}`} className={linkClass}>
                {request.item.title}
              </Link>
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900 dark:bg-amber-900/50 dark:text-amber-100">
                Requested
              </span>
            </div>
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              {formatDateRange(fromDbDate(request.startDate), fromDbDate(request.endDate))}
            </p>
            <div className="flex flex-wrap items-center gap-4">
              <ChatLink
                communityId={access.communityId}
                requestId={request.id}
                unread={unreadCounts.get(request.id) ?? 0}
                itemTitle={request.item.title}
              />
              <CancelRequestButton
                communityId={access.communityId}
                requestId={request.id}
                itemTitle={request.item.title}
              />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
