import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import type { ReactElement } from "react";
import { communityPathFor, itemPathFor } from "@/lib/auth/routes";
import { REVIEW_REASON_LABELS } from "@/lib/items/review-reasons";
import { moderationReasonLabel } from "@/lib/moderation/labels";
import { formatHours, hoursSince } from "@/lib/items/review-wait";
import { getCommunityAccess } from "@/server/auth/community-access";
import { listMyListings, type MyListing } from "@/server/dal/my-listings";

const STATE_LABELS: Record<MyListing["state"], string> = {
  awaiting_review: "Awaiting review",
  live: "Live",
  not_approved: "Not approved",
  removed: "Removed by an admin",
};

const STATE_BADGE_CLASSES: Record<MyListing["state"], string> = {
  awaiting_review: "bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-100",
  live: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200",
  not_approved: "bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-200",
  removed: "bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-200",
};

const linkClass =
  "font-medium text-emerald-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 dark:text-emerald-400";

/**
 * The member-only part of /c/[communityId]/my-listings: the lender's own
 * listings in this community and where each one stands.
 *
 * 1. `getCommunityAccess` resolves the user from the session (or redirects to
 *    sign-in), validates the route params, and checks membership. Anything but
 *    "allow" renders not-found.
 * 2. Only then are listings read, for the session user and the validated
 *    community, by a query that scopes owner and membership itself.
 *
 * Only live listings link to the item page; held and rejected ones aren't
 * visible there. The admin's note renders as plain text. Per-user data on
 * every request (no "use cache"), so it must sit inside `<Suspense>`.
 */
export async function MyListingsContent({ params }: { params: Promise<unknown> }): Promise<ReactElement> {
  // Request time only: the session check (Auth.js) generates random values,
  // which Cache Components doesn't allow during prerendering.
  await connection();
  const routeParams = await params;
  const { user, access } = await getCommunityAccess({
    params: routeParams,
    level: "member",
    callbackPath: communityPathFor(routeParams, "/my-listings"),
  });
  if (access.decision !== "allow") {
    notFound();
  }

  const listings = await listMyListings({ id: user.id }, access.communityId);
  const now = new Date();

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight">My listings</h1>
      </header>

      {listings.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-black/15 p-6 text-sm text-zinc-600 dark:border-white/20 dark:text-zinc-400">
          You haven&apos;t listed anything in this community yet.
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {listings.map((listing) => (
            <MyListingCard key={listing.id} communityId={access.communityId} listing={listing} now={now} />
          ))}
        </ul>
      )}
    </div>
  );
}

function MyListingCard({
  communityId,
  listing,
  now,
}: {
  communityId: string;
  listing: MyListing;
  now: Date;
}): ReactElement {
  return (
    <li className="flex flex-col gap-2 rounded-2xl border border-black/10 bg-white p-5 shadow-sm dark:border-white/15 dark:bg-zinc-900">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-base font-semibold">
          {listing.state === "live" ? (
            <Link href={itemPathFor({ communityId, itemId: listing.id })} className={linkClass}>
              {listing.title}
            </Link>
          ) : (
            listing.title
          )}
        </h2>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATE_BADGE_CLASSES[listing.state]}`}>
          {STATE_LABELS[listing.state]}
        </span>
      </div>

      {listing.state === "awaiting_review" && listing.submittedAt ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Submitted {formatHours(hoursSince(listing.submittedAt, now))} ago
        </p>
      ) : null}

      {listing.state === "not_approved" && listing.reviewReason ? (
        <p className="text-sm text-zinc-700 dark:text-zinc-300">Reason: {REVIEW_REASON_LABELS[listing.reviewReason]}</p>
      ) : null}
      {listing.state === "not_approved" && listing.reviewNote ? (
        <p className="whitespace-pre-line text-sm text-zinc-700 dark:text-zinc-300">{listing.reviewNote}</p>
      ) : null}

      {listing.state === "removed" && listing.removalReason ? (
        <p className="text-sm text-zinc-700 dark:text-zinc-300">Reason: {moderationReasonLabel(listing.removalReason)}</p>
      ) : null}
      {listing.state === "removed" && listing.removalNote ? (
        <p className="whitespace-pre-line text-sm text-zinc-700 dark:text-zinc-300">{listing.removalNote}</p>
      ) : null}
    </li>
  );
}
