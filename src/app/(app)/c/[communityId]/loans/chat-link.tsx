import Link from "next/link";
import type { ReactElement } from "react";
import { chatPathFor } from "@/lib/auth/routes";

/** "Messages" link to a request's chat thread, with the caller's unread count (US-9 AC1, AC6). */
export function ChatLink({
  communityId,
  requestId,
  unread,
  itemTitle,
}: {
  communityId: string;
  requestId: string;
  unread: number;
  itemTitle: string;
}): ReactElement {
  return (
    <Link
      href={chatPathFor(communityId, requestId)}
      aria-label={unread > 0 ? `Messages about ${itemTitle}, ${unread} unread` : `Messages about ${itemTitle}`}
      className="inline-flex items-center gap-2 text-sm font-medium text-emerald-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 dark:text-emerald-400"
    >
      Messages
      {unread > 0 ? (
        <span className="rounded-full bg-emerald-700 px-2 py-0.5 text-xs font-semibold text-white">{unread} unread</span>
      ) : null}
    </Link>
  );
}
