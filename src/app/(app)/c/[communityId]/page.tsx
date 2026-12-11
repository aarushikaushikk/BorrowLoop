import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CommunityListingsContent } from "@/app/(app)/c/[communityId]/community-listings-content";
import { CommunitySubpageLink } from "@/app/(app)/c/[communityId]/community-subpage-link";
import { NotificationsLink } from "@/app/(app)/notifications/notifications-link";

export const metadata: Metadata = {
  title: "Community · BorrowLoop",
};

export default function CommunityPage({ params }: PageProps<"/c/[communityId]">) {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-4 py-10 font-sans sm:px-6 sm:py-16">
      <nav aria-label="Community" className="flex flex-wrap gap-4">
        <Link
          href="/communities"
          className="text-sm font-medium text-emerald-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 dark:text-emerald-400"
        >
          ← Your communities
        </Link>
        {/* Reads the route params, so it streams in; no fallback text needed. */}
        <Suspense fallback={null}>
          <CommunitySubpageLink params={params} subpath="/my-listings" label="My listings" />
        </Suspense>
        <Suspense fallback={null}>
          <CommunitySubpageLink params={params} subpath="/loans" label="My loans" />
        </Suspense>
        {/* Per-user unread count, so it streams in; no fallback text needed. */}
        <Suspense fallback={null}>
          <NotificationsLink />
        </Suspense>
      </nav>

      <Suspense
        fallback={
          <p role="status" className="text-sm text-zinc-600 dark:text-zinc-400">
            Loading community…
          </p>
        }
      >
        <CommunityListingsContent params={params} />
      </Suspense>
    </main>
  );
}
