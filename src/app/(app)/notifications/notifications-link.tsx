import Link from "next/link";
import { connection } from "next/server";
import type { ReactElement } from "react";
import { NOTIFICATIONS_PATH } from "@/lib/auth/routes";
import { getCurrentUser } from "@/server/auth/session";
import { countUnreadNotifications } from "@/server/dal/notifications";

/** The most the link shows; more reads "99+". */
const MAX_SHOWN = 99;

/**
 * The "Notifications (n)" nav link (#57). Counts the session user's unread
 * notifications on every request (no "use cache": per-user data), so it must
 * sit inside `<Suspense>`. Renders nothing when signed out; the page it sits
 * on does its own access check.
 */
export async function NotificationsLink(): Promise<ReactElement | null> {
  // Request time only: the session check (Auth.js) generates random values,
  // which Cache Components doesn't allow during prerendering.
  await connection();
  const user = await getCurrentUser();
  if (!user) {
    return null;
  }

  const unread = await countUnreadNotifications({ id: user.id });
  const shown = unread > MAX_SHOWN ? `${MAX_SHOWN}+` : String(unread);

  return (
    <Link
      href={NOTIFICATIONS_PATH}
      aria-label={unread > 0 ? `Notifications, ${unread} unread` : undefined}
      className="text-sm font-medium text-emerald-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 dark:text-emerald-400"
    >
      {unread > 0 ? `Notifications (${shown})` : "Notifications"}
    </Link>
  );
}
