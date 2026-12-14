import type { Metadata } from "next";
import { Suspense } from "react";
import { ChatContent } from "@/app/(app)/c/[communityId]/requests/[requestId]/chat/chat-content";
import { CommunitySubpageLink } from "@/app/(app)/c/[communityId]/community-subpage-link";

export const metadata: Metadata = {
  title: "Messages · BorrowLoop",
  // Private conversation: keep it out of search indexes.
  robots: { index: false },
};

export default function ChatPage({ params }: PageProps<"/c/[communityId]/requests/[requestId]/chat">) {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-10 font-sans sm:px-6 sm:py-16">
      <nav aria-label="Breadcrumb">
        <Suspense fallback={null}>
          <CommunitySubpageLink params={params} subpath="/loans" label="← Back to my loans" />
        </Suspense>
      </nav>
      <Suspense
        fallback={
          <p role="status" className="text-sm text-zinc-600 dark:text-zinc-400">
            Loading the conversation…
          </p>
        }
      >
        <ChatContent params={params} />
      </Suspense>
    </main>
  );
}
