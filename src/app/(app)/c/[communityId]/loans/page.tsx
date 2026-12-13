import type { Metadata } from "next";
import { Suspense } from "react";
import { CommunitySubpageLink } from "@/app/(app)/c/[communityId]/community-subpage-link";
import { IncomingRequestsContent } from "@/app/(app)/c/[communityId]/loans/incoming-requests-content";
import { MyLoansContent } from "@/app/(app)/c/[communityId]/loans/my-loans-content";
import { MyRequestsContent } from "@/app/(app)/c/[communityId]/loans/my-requests-content";

export const metadata: Metadata = {
  title: "My loans · BorrowLoop",
};

export default function MyLoansPage({ params }: PageProps<"/c/[communityId]/loans">) {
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
            Loading your loans…
          </p>
        }
      >
        <MyLoansContent params={params} />
      </Suspense>

      {/* Pending requests for the user's own items (chat before approval); renders nothing when there are none. */}
      <Suspense fallback={null}>
        <IncomingRequestsContent params={params} />
      </Suspense>

      {/* The borrower's pending requests; renders nothing when there are none. */}
      <Suspense fallback={null}>
        <MyRequestsContent params={params} />
      </Suspense>
    </main>
  );
}
