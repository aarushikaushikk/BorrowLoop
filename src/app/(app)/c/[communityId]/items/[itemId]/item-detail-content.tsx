import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import type { ReactElement } from "react";
import { BlockedDatesForm } from "@/app/(app)/c/[communityId]/items/[itemId]/blocked-dates-form";
import { RemoveBlockButton } from "@/app/(app)/c/[communityId]/items/[itemId]/remove-block-button";
import { ReportListingForm } from "@/app/(app)/c/[communityId]/items/[itemId]/report-listing-form";
import { RequestLoanForm } from "@/app/(app)/c/[communityId]/items/[itemId]/request-loan-form";
import { ReviewRequestButtons } from "@/app/(app)/c/[communityId]/items/[itemId]/review-request-buttons";
import { chatPathFor, communityPathFor, itemPathFor } from "@/lib/auth/routes";
import { formatDateRange, todayUtc } from "@/lib/dates/calendar-date";
import { ITEM_CATEGORY_LABELS, ITEM_CONDITION_LABELS } from "@/lib/items/labels";
import { REVIEW_REASON_LABELS } from "@/lib/items/review-reasons";
import { itemRouteParamsSchema } from "@/lib/validation/availability";
import { getCommunityAccess } from "@/server/auth/community-access";
import {
  getItemAvailability,
  type ItemAvailabilityView,
  type ItemSummary,
  type ListingReview,
} from "@/server/dal/availability";
import { getItemBookingView, type ItemBookingView, type OwnLoanRequest } from "@/server/dal/loan-request-views";

/**
 * The member-only part of /c/[communityId]/items/[itemId].
 *
 * 1. Route params are validated (strict) before anything else. Invalid ones
 *    render not-found without touching the session or the database.
 * 2. `getCommunityAccess` resolves the session user (or redirects to sign-in,
 *    returning here) and checks membership. It gets only the community ID,
 *    because its params schema is strict too.
 * 3. `getItemAvailability` reads the item for the session user in the
 *    authorized community. The query allows PUBLISHED items, plus the session
 *    user's own items awaiting review or rejected (#58). A missing, draft or
 *    inaccessible item renders the same not-found.
 * 4. Notes and the add/remove controls render only in the owner view, which
 *    the data layer decides from the session user. Borrowers get dates only.
 *    A listing awaiting review shows a banner and keeps the controls; a
 *    rejected one is read-only, with the reason and the admin's note as text.
 * 5. US-5: `getItemBookingView` adds approved-loan dates (dates only, for
 *    everyone), the owner's pending requests with Approve/Decline, and, for
 *    everyone else, the request form and their own requests' statuses.
 *    Showing a Declined status is not a notification; delivery is pending D16.
 *    It reads PUBLISHED items only, so it runs only for a live listing (#58):
 *    a listing awaiting review or rejected can't be requested or booked.
 *
 * Per-user data on every request (no "use cache"), so it sits inside
 * <Suspense>. Because the page has started streaming by then, not-found here
 * keeps HTTP 200 (Next adds noindex); the proxy already returns a real 404 to
 * non-members of the community.
 */
export async function ItemDetailContent({ params }: { params: Promise<unknown> }): Promise<ReactElement> {
  // Request time only: the session check (Auth.js) generates random values,
  // which Cache Components doesn't allow during prerendering.
  await connection();
  const parsed = itemRouteParamsSchema.safeParse(await params);
  if (!parsed.success) {
    notFound();
  }

  const { user, access } = await getCommunityAccess({
    params: { communityId: parsed.data.communityId },
    level: "member",
    callbackPath: itemPathFor(parsed.data),
  });
  if (access.decision !== "allow") {
    notFound();
  }

  const today = todayUtc(new Date());
  const view = await getItemAvailability(
    { id: user.id },
    { communityId: access.communityId, itemId: parsed.data.itemId },
    today,
  );
  if (!view) {
    notFound();
  }
  // Booking data exists only for a live listing; other members only ever see live ones.
  const isLive = view.viewer === "member" || view.listingState === "live";
  let booking: ItemBookingView | null = null;
  if (isLive) {
    booking = await getItemBookingView(
      { id: user.id },
      { communityId: access.communityId, itemId: parsed.data.itemId },
      today,
    );
    if (!booking) {
      notFound();
    }
  }

  const { item } = view;
  return (
    <div className="flex flex-col gap-8">
      <Link
        href={communityPathFor({ communityId: item.communityId })}
        className="self-start text-sm font-medium text-emerald-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 dark:text-emerald-400"
      >
        ← Back to community
      </Link>

      {view.viewer === "owner" && view.listingState === "awaiting_review" ? (
        <div
          role="status"
          className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-100"
        >
          <p>
            <strong className="font-semibold">Awaiting review.</strong> Only you can see this listing until a community
            admin approves it. Dates you block now apply once it&apos;s live.
          </p>
        </div>
      ) : null}

      <ItemPhotos item={item} />

      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{item.title}</h1>
        <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
          {ITEM_CATEGORY_LABELS[item.category]} · {ITEM_CONDITION_LABELS[item.condition]}
        </p>
        <p className="text-sm text-zinc-700 dark:text-zinc-300">{item.description}</p>
      </header>

      {"review" in view ? (
        <NotApproved review={view.review} />
      ) : (
        <AvailabilitySections view={view} booking={booking} today={today} />
      )}
    </div>
  );
}

/**
 * The blocked ranges, plus the owner's add form. Not shown for a rejected
 * listing. Booking sections (reserved dates, requests) need `booking`, which is
 * null for a listing awaiting review.
 */
function AvailabilitySections({
  view,
  booking,
  today,
}: {
  view: Extract<ItemAvailabilityView, { blocks: unknown }>;
  booking: ItemBookingView | null;
  today: string;
}): ReactElement {
  const { item } = view;
  return (
    <>
      <section aria-labelledby="availability-heading" className="flex flex-col gap-3">
        <h2 id="availability-heading" className="text-lg font-semibold">
          Unavailable dates
        </h2>
        <BlockList view={view} />
        {booking ? <BookedList reserved={booking.reserved} /> : null}
      </section>

      {!booking ? null : view.viewer === "owner" ? (
        <section aria-labelledby="pending-requests-heading" className="flex flex-col gap-3">
          <h2 id="pending-requests-heading" className="text-lg font-semibold">
            Pending requests
          </h2>
          <PendingRequestList communityId={item.communityId} requests={booking.pendingRequests} />
        </section>
      ) : (
        <>
          <section
            aria-labelledby="request-heading"
            className="flex flex-col gap-4 rounded-2xl border border-black/10 bg-white p-5 shadow-sm dark:border-white/15 dark:bg-zinc-900"
          >
            <h2 id="request-heading" className="text-lg font-semibold">
              Request to borrow
            </h2>
            <RequestLoanForm communityId={item.communityId} itemId={item.id} today={today} />
          </section>
          <section aria-labelledby="my-requests-heading" className="flex flex-col gap-3">
            <h2 id="my-requests-heading" className="text-lg font-semibold">
              Your requests
            </h2>
            <MyRequestList communityId={item.communityId} requests={booking.myRequests} />
          </section>
          <section aria-labelledby="report-heading" className="flex flex-col gap-3">
            <h2 id="report-heading" className="text-lg font-semibold">
              Report this listing
            </h2>
            <ReportListingForm communityId={item.communityId} itemId={item.id} />
          </section>
        </>
      )}

      {view.viewer === "owner" ? (
        <section
          aria-labelledby="block-dates-heading"
          className="flex flex-col gap-4 rounded-2xl border border-black/10 bg-white p-5 shadow-sm dark:border-white/15 dark:bg-zinc-900"
        >
          <h2 id="block-dates-heading" className="text-lg font-semibold">
            Block dates
          </h2>
          <BlockedDatesForm communityId={item.communityId} itemId={item.id} today={today} />
        </section>
      ) : null}
    </>
  );
}

/** A rejected listing, read-only: the reason and the admin's note, as plain text. */
function NotApproved({ review }: { review: ListingReview }): ReactElement {
  return (
    <section
      aria-labelledby="review-heading"
      className="flex flex-col gap-2 rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-900 dark:border-red-900 dark:bg-red-950/50 dark:text-red-100"
    >
      <h2 id="review-heading" className="text-lg font-semibold">
        Not approved
      </h2>
      <p>A community admin didn&apos;t approve this listing, so other members can&apos;t see it.</p>
      {review.reason ? <p>Reason: {REVIEW_REASON_LABELS[review.reason]}</p> : null}
      {review.note ? <p className="whitespace-pre-line">{review.note}</p> : null}
    </section>
  );
}

/** The cover photo large, then the rest as thumbnails, in position order. */
function ItemPhotos({ item }: { item: ItemSummary }): ReactElement {
  const [cover, ...rest] = item.photos;
  if (!cover) {
    return (
      <div className="flex aspect-[4/3] w-full items-center justify-center rounded-2xl bg-zinc-100 text-sm text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
        No photo
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl bg-zinc-100 dark:bg-zinc-800">
        <Image
          src={cover.url}
          alt={`Photo of ${item.title}`}
          fill
          sizes="(min-width: 672px) 672px, 100vw"
          className="object-cover"
          // Above the fold and the page's largest paint; the thumbnails stay lazy.
          loading="eager"
        />
      </div>
      {rest.length > 0 ? (
        <div className="flex flex-wrap gap-3">
          {rest.map((photo, index) => (
            <div
              key={`${index}-${photo.url}`}
              className="relative h-24 w-24 overflow-hidden rounded-xl bg-zinc-100 dark:bg-zinc-800"
            >
              <Image
                src={photo.url}
                alt={`Photo ${index + 2} of ${item.title}`}
                fill
                sizes="96px"
                className="object-cover"
              />
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

const listClass = "flex flex-col divide-y divide-black/10 rounded-2xl border border-black/10 dark:divide-white/15 dark:border-white/15";

const STATUS_LABELS = {
  PENDING: "Pending",
  APPROVED: "Approved",
  DECLINED: "Declined",
  CANCELLED: "Cancelled",
} as const satisfies Record<OwnLoanRequest["status"], string>;

/** Dates reserved by approved loans: dates only, for every member. Nothing when none are booked. */
function BookedList({ reserved }: { reserved: ItemBookingView["reserved"] }): ReactElement | null {
  if (reserved.length === 0) {
    return null;
  }
  return (
    <>
      <h3 id="booked-heading" className="text-sm font-semibold">
        Booked
      </h3>
      <ul aria-labelledby="booked-heading" className={listClass}>
        {reserved.map((range) => (
          <li key={`${range.startDate}:${range.endDate}`} className="px-4 py-3 text-sm font-medium">
            {formatDateRange(range.startDate, range.endDate)}
          </li>
        ))}
      </ul>
    </>
  );
}

const chatLinkClass =
  "text-sm font-medium text-emerald-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 dark:text-emerald-400";

/** The owner's pending requests: dates, the borrower's display name, and Approve/Decline. */
function PendingRequestList({
  communityId,
  requests,
}: {
  communityId: string;
  requests: ItemBookingView["pendingRequests"];
}): ReactElement {
  if (requests.length === 0) {
    return <p className="text-sm text-zinc-600 dark:text-zinc-400">No pending requests.</p>;
  }
  return (
    <ul aria-labelledby="pending-requests-heading" className={listClass}>
      {requests.map((request) => {
        const rangeLabel = formatDateRange(request.startDate, request.endDate);
        const borrower = request.borrowerName ?? "A member";
        return (
          <li key={request.id} className="flex flex-wrap items-start justify-between gap-4 px-4 py-3">
            <div className="flex flex-col gap-1">
              <span className="text-sm font-medium">{rangeLabel}</span>
              <span className="text-sm text-zinc-600 dark:text-zinc-400">{borrower}</span>
            </div>
            <div className="flex flex-col items-end gap-2">
              <ReviewRequestButtons communityId={communityId} requestId={request.id} requestLabel={`${rangeLabel} from ${borrower}`} />
              <Link href={chatPathFor(communityId, request.id)} className={chatLinkClass}>
                Message {borrower}
              </Link>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** The signed-in borrower's own requests for this item, with their statuses. */
function MyRequestList({
  communityId,
  requests,
}: {
  communityId: string;
  requests: ItemBookingView["myRequests"];
}): ReactElement {
  if (requests.length === 0) {
    return <p className="text-sm text-zinc-600 dark:text-zinc-400">You haven&apos;t requested this item yet.</p>;
  }
  return (
    <ul aria-labelledby="my-requests-heading" className={listClass}>
      {requests.map((request) => (
        <li key={request.id} className="flex items-center justify-between gap-4 px-4 py-3 text-sm">
          <span className="font-medium">{formatDateRange(request.startDate, request.endDate)}</span>{" "}
          <span className="text-zinc-600 dark:text-zinc-400">{STATUS_LABELS[request.status]}</span>{" "}
          <Link href={chatPathFor(communityId, request.id)} className={chatLinkClass}>
            Message the lender
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** The blocked ranges: dates only for members; dates, notes and Remove for the owner. */
function BlockList({ view }: { view: Extract<ItemAvailabilityView, { blocks: unknown }> }): ReactElement {
  if (view.blocks.length === 0) {
    return <p className="text-sm text-zinc-600 dark:text-zinc-400">No blocked dates.</p>;
  }

  if (view.viewer === "member") {
    return (
      <ul aria-labelledby="availability-heading" className={listClass}>
        {view.blocks.map((block) => (
          <li key={block.id} className="px-4 py-3 text-sm font-medium">
            {formatDateRange(block.startDate, block.endDate)}
          </li>
        ))}
      </ul>
    );
  }

  return (
    <ul aria-labelledby="availability-heading" className={listClass}>
      {view.blocks.map((block) => {
        const rangeLabel = formatDateRange(block.startDate, block.endDate);
        return (
          <li key={block.id} className="flex items-start justify-between gap-4 px-4 py-3">
            <div className="flex flex-col gap-1">
              <span className="text-sm font-medium">{rangeLabel}</span>
              {block.note ? (
                <span className="text-sm text-zinc-600 dark:text-zinc-400">Private note: {block.note}</span>
              ) : null}
            </div>
            <RemoveBlockButton communityId={view.item.communityId} availabilityId={block.id} rangeLabel={rangeLabel} />
          </li>
        );
      })}
    </ul>
  );
}
