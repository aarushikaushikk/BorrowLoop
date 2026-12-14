import type { Metadata } from "next";
import { Suspense } from "react";
import { CommunitySubpageLink } from "@/app/(app)/c/[communityId]/community-subpage-link";
import { SearchContent } from "@/app/(app)/c/[communityId]/search/search-content";

export const metadata: Metadata = {
  title: "Search · BorrowLoop",
};

export default function SearchPage({ params, searchParams }: PageProps<"/c/[communityId]/search">) {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-4 py-10 font-sans sm:px-6 sm:py-16">
      <nav aria-label="Breadcrumb">
        {/* Reads the route params, so it streams in; no fallback text needed. */}
        <Suspense fallback={null}>
          <CommunitySubpageLink params={params} subpath="" label="← Back to the community" />
        </Suspense>
      </nav>

      <Suspense
        fallback={
          <p role="status" className="text-sm text-zinc-600 dark:text-zinc-400">
            Loading search…
          </p>
        }
      >
        <SearchContent params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
