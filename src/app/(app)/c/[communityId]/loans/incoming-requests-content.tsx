import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import type { ReactElement } from "react";
import { ChatLink } from "@/app/(app)/c/[communityId]/loans/chat-link";
import { communityPathFor } from "@/lib/auth/routes";
import { formatDateRange, fromDbDate } from "@/lib/dates/calendar-date";
import { getCommunityAccess } from "@/server/auth/community-access";
import { listIncomingPendingRequests } from "@/server/dal/incoming-requests";
import { getUnreadCounts } from "@/server/dal/messages";

const linkClass =
  "font-medium text-emerald-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 dark:text-emerald-400";

/**
 * The lender's side of /c/[communityId]/loans (US-9 AC1, AC6): pending requests
 * for the user's own items, each with a chat link and the unread count, so a
 * lender can talk to the borrower before approving. Approving and declining
 * stay on the item page. Same access check as the other loans sections;
 * renders nothing when there are none. Names render as plain text.
 */
export async function IncomingRequestsContent({ params }: { params: Promise<unknown> }): Promise<ReactElement> {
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

  const requests = await listIncomingPendingRequests({ id: user.id }, access.communityId);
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
      <h2 className="text-xl font-semibold tracking-tight">Requests for your items</h2>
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
              {request.borrowerName ?? "A member"} · {formatDateRange(fromDbDate(request.startDate), fromDbDate(request.endDate))}
            </p>
            <div>
              <ChatLink
                communityId={access.communityId}
                requestId={request.id}
                unread={unreadCounts.get(request.id) ?? 0}
                itemTitle={request.item.title}
              />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
