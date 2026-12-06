import Image from "next/image";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import type { ReactElement } from "react";
import { ReviewListingForm } from "@/app/(app)/c/[communityId]/admin/review-listing-form";
import { communityPathFor } from "@/lib/auth/routes";
import { ITEM_CATEGORY_LABELS, ITEM_CONDITION_LABELS } from "@/lib/items/labels";
import { hoursWaiting, isOverReviewTarget } from "@/lib/items/review-wait";
import { getCommunityAccess } from "@/server/auth/community-access";
import { listPendingListings, type PendingListing } from "@/server/dal/listing-review";
import { getAdministeredCommunity } from "@/server/dal/memberships";

/**
 * The admin-only part of /c/[communityId]/admin.
 *
 * The proxy normally answers non-admins before this renders (403 for members,
 * 404 for non-members). This component checks again on its own, so a matcher
 * mistake can never expose admin content:
 * - not_found renders the not-found UI;
 * - forbidden renders a fixed notice with no community data.
 *
 * For admins it shows the queue of listings awaiting review (US-2), oldest
 * first. Wait times are computed from `submittedAt` at request time; nothing
 * here is cached. All listing text and the lender's name render as plain text.
 */
export async function CommunityAdminContent({ params }: { params: Promise<unknown> }): Promise<ReactElement> {
  // Request time only: the session check (Auth.js) generates random values,
  // which Cache Components doesn't allow during prerendering.
  await connection();
  const routeParams = await params;
  const { user, access } = await getCommunityAccess({
    params: routeParams,
    level: "admin",
    callbackPath: communityPathFor(routeParams, "/admin"),
  });
  if (access.decision === "not_found") {
    notFound();
  }
  if (access.decision === "forbidden") {
    return (
      <div role="alert" className="rounded-2xl border border-black/10 p-6 dark:border-white/15">
        <h1 className="text-xl font-semibold">Access denied</h1>
        <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">Only community admins can open this page.</p>
      </div>
    );
  }

  const [community, queue] = await Promise.all([
    getAdministeredCommunity({ id: user.id }, access.communityId),
    listPendingListings({ id: user.id }, access.communityId),
  ]);
  if (!community) {
    // Admin role removed between the check and the read.
    notFound();
  }

  return (
    <div className="flex flex-col gap-4">
      <header>
        <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
          Community admin
        </p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight">{community.name}</h1>
      </header>
      <ReviewQueue communityId={access.communityId} queue={queue} now={new Date()} />
    </div>
  );
}

/** "Waiting 26 hours", or "Waiting less than an hour" under one hour. */
function waitingText(hours: number): string {
  if (hours === 0) return "Waiting less than an hour";
  return `Waiting ${hours} ${hours === 1 ? "hour" : "hours"}`;
}

function ReviewQueue({
  communityId,
  queue,
  now,
}: {
  communityId: string;
  queue: PendingListing[];
  now: Date;
}): ReactElement {
  const overTarget = queue.filter((listing) => isOverReviewTarget(listing.submittedAt, now)).length;

  return (
    <section aria-labelledby="review-queue-heading" className="mt-4 flex flex-col gap-4">
      <div>
        <h2 id="review-queue-heading" className="text-lg font-semibold">
          Listings awaiting review
        </h2>
        {queue.length > 0 ? (
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            {queue.length} waiting · {overTarget} over 24h
          </p>
        ) : null}
      </div>
      {queue.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-black/15 p-6 text-sm text-zinc-600 dark:border-white/20 dark:text-zinc-400">
          No listings are waiting for review.
        </p>
      ) : (
        <ul aria-labelledby="review-queue-heading" className="flex flex-col gap-4">
          {queue.map((listing) => (
            <PendingListingCard key={listing.id} communityId={communityId} listing={listing} now={now} />
          ))}
        </ul>
      )}
    </section>
  );
}

function PendingListingCard({
  communityId,
  listing,
  now,
}: {
  communityId: string;
  listing: PendingListing;
  now: Date;
}): ReactElement {
  const over = isOverReviewTarget(listing.submittedAt, now);

  return (
    <li className="flex flex-col gap-4 rounded-2xl border border-black/10 bg-white p-5 shadow-sm dark:border-white/15 dark:bg-zinc-900">
      <div className="flex flex-col gap-4 sm:flex-row">
        <div className="relative h-32 w-32 shrink-0 overflow-hidden rounded-xl bg-zinc-100 dark:bg-zinc-800">
          {listing.photo ? (
            <Image
              src={listing.photo.url}
              alt={`Photo of ${listing.title}`}
              fill
              sizes="128px"
              className="object-cover"
            />
          ) : (
            <div className="flex h-full items-center justify-center text-sm text-zinc-500 dark:text-zinc-400">
              No photo
            </div>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold">{listing.title}</h3>
            {listing.isOwn ? (
              <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs font-semibold text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
                Your listing
              </span>
            ) : null}
            {over ? (
              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900 dark:bg-amber-900/50 dark:text-amber-100">
                Waiting over 24h
              </span>
            ) : null}
          </div>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            {ITEM_CATEGORY_LABELS[listing.category]} · {ITEM_CONDITION_LABELS[listing.condition]}
          </p>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">Listed by {listing.ownerName ?? "A member"}</p>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            {waitingText(hoursWaiting(listing.submittedAt, now))}
          </p>
          <p className="mt-2 whitespace-pre-line text-sm">{listing.description}</p>
        </div>
      </div>
      <ReviewListingForm communityId={communityId} itemId={listing.id} title={listing.title} />
    </li>
  );
}
