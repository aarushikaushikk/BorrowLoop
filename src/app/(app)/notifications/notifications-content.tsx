import Link from "next/link";
import { connection } from "next/server";
import type { ReactElement } from "react";
import { MarkNotificationsRead } from "@/app/(app)/notifications/mark-notifications-read";
import { NOTIFICATIONS_PATH } from "@/lib/auth/routes";
import { formatDateRange, fromDbDate } from "@/lib/dates/calendar-date";
import { moderationReasonLabel } from "@/lib/moderation/labels";
import { REVIEW_REASON_LABELS } from "@/lib/items/review-reasons";
import { formatHours, hoursSince } from "@/lib/items/review-wait";
import { requireUser } from "@/server/auth/session";
import { listNotifications, type NotificationView } from "@/server/dal/notifications";

const linkClass =
  "text-sm font-medium text-emerald-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 dark:text-emerald-400";

/**
 * The signed-in part of /notifications (#57): the user's notifications across
 * their communities, newest first.
 *
 * 1. `requireUser` resolves the user from the session, or redirects to sign-in
 *    before anything is read.
 * 2. Notifications are read for the session user only, by a query that also
 *    scopes them to communities the user still belongs to.
 * 3. When any are unread, a client component marks them read up to the newest
 *    one shown, after the page opens; nothing is written while rendering.
 *
 * Titles, names and notes render as plain text. Per-user data on every request
 * (no "use cache"), so it must sit inside `<Suspense>`.
 */
export async function NotificationsContent(): Promise<ReactElement> {
  // Request time only: the session check (Auth.js) generates random values,
  // which Cache Components doesn't allow during prerendering.
  await connection();
  const user = await requireUser(NOTIFICATIONS_PATH);
  const notifications = await listNotifications({ id: user.id });
  const now = new Date();

  const newest = notifications[0];
  const anyUnread = notifications.some((notification) => !notification.read);

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight">Notifications</h1>
      </header>

      {notifications.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-black/15 p-6 text-sm text-zinc-600 dark:border-white/20 dark:text-zinc-400">
          No notifications yet.
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {notifications.map((notification) => (
            <NotificationCard key={notification.id} notification={notification} now={now} />
          ))}
        </ul>
      )}

      {anyUnread && newest ? <MarkNotificationsRead upTo={newest.createdAt.toISOString()} /> : null}
    </div>
  );
}

function NotificationCard({ notification, now }: { notification: NotificationView; now: Date }): ReactElement {
  const { community } = notification;

  return (
    <li
      className={`flex flex-col gap-2 rounded-2xl border p-5 shadow-sm ${
        notification.read
          ? "border-black/10 bg-white dark:border-white/15 dark:bg-zinc-900"
          : "border-emerald-300 bg-emerald-50 dark:border-emerald-700 dark:bg-emerald-950/40"
      }`}
    >
      <div className="flex flex-wrap items-center gap-2">
        {notification.read ? null : (
          <span className="rounded-full bg-emerald-600 px-2.5 py-0.5 text-xs font-semibold text-white">New</span>
        )}
        <span className="text-xs text-zinc-600 dark:text-zinc-400">
          {formatHours(hoursSince(notification.createdAt, now))} ago
        </span>
      </div>

      {notification.kind === "listing_approved" ? (
        <>
          <p className="text-sm">
            Your listing <strong>{notification.listing.title}</strong> in {community.name} was approved and is now live.
          </p>
          <Link href={`/c/${community.id}/my-listings`} className={linkClass}>
            View My listings
          </Link>
        </>
      ) : null}

      {notification.kind === "listing_rejected" ? (
        <>
          <p className="text-sm">
            Your listing <strong>{notification.listing.title}</strong> in {community.name} was not approved.
          </p>
          {notification.listing.reason ? (
            <p className="text-sm text-zinc-700 dark:text-zinc-300">
              Reason: {REVIEW_REASON_LABELS[notification.listing.reason]}
            </p>
          ) : null}
          {notification.listing.note ? (
            <p className="whitespace-pre-line text-sm text-zinc-700 dark:text-zinc-300">{notification.listing.note}</p>
          ) : null}
          <Link href={`/c/${community.id}/my-listings`} className={linkClass}>
            View My listings
          </Link>
        </>
      ) : null}

      {notification.kind === "listing_submitted" ? (
        <>
          <p className="text-sm">
            {notification.listing.lenderName ?? "A member"} submitted <strong>{notification.listing.title}</strong> for
            review in {community.name}.
          </p>
          {notification.listing.awaitingReview ? null : (
            <p className="text-sm text-zinc-600 dark:text-zinc-400">Already reviewed</p>
          )}
          <Link href={`/c/${community.id}/admin`} className={linkClass}>
            Open the review queue
          </Link>
        </>
      ) : null}

      {notification.kind === "loan_request_declined" ? (
        <>
          <p className="text-sm">
            Your request to borrow <strong>{notification.listing.title}</strong> in {community.name} for{" "}
            {formatDateRange(fromDbDate(notification.request.startDate), fromDbDate(notification.request.endDate))} was
            declined.
          </p>
          <Link href={`/c/${community.id}/items/${notification.listing.id}`} className={linkClass}>
            View the item
          </Link>
        </>
      ) : null}

      {notification.kind === "listing_removed" || notification.kind === "listing_report_dismissed" ? (
        <>
          <p className="text-sm">
            {notification.kind === "listing_removed" ? (
              <>
                An admin removed your listing <strong>{notification.listing.title}</strong> in {community.name} after a
                report. It is no longer visible to members.
              </>
            ) : (
              <>
                A report on your listing <strong>{notification.listing.title}</strong> in {community.name} was
                dismissed. It stays live.
              </>
            )}
          </p>
          <p className="text-sm text-zinc-700 dark:text-zinc-300">
            Reason: {moderationReasonLabel(notification.decision.reason)}
          </p>
          {notification.decision.note ? (
            <p className="whitespace-pre-line text-sm text-zinc-700 dark:text-zinc-300">{notification.decision.note}</p>
          ) : null}
          <Link href={`/c/${community.id}/my-listings`} className={linkClass}>
            View My listings
          </Link>
        </>
      ) : null}

      {notification.kind === "open_request_posted" ? (
        <>
          <p className="whitespace-pre-line text-sm">
            {notification.openRequest.requesterName ?? "A member"} is looking for:{" "}
            <strong>{notification.openRequest.description}</strong>
            {notification.openRequest.startDate && notification.openRequest.endDate
              ? ` (${formatDateRange(
                  fromDbDate(notification.openRequest.startDate),
                  fromDbDate(notification.openRequest.endDate),
                )})`
              : null}{" "}
            in {community.name}.
          </p>
          <Link href={`/c/${community.id}/search`} className={linkClass}>
            Search this community
          </Link>
        </>
      ) : null}

      {notification.kind === "loan_due_tomorrow" ? (
        <>
          <p className="text-sm">
            Your loan of <strong>{notification.listing.title}</strong> in {community.name} is due back tomorrow,{" "}
            {formatDateRange(fromDbDate(notification.loan.endDate), fromDbDate(notification.loan.endDate))}.
          </p>
          <Link href={`/c/${community.id}/loans`} className={linkClass}>
            View My loans
          </Link>
        </>
      ) : null}
    </li>
  );
}
