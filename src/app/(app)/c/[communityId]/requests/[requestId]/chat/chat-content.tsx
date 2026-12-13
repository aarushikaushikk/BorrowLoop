import { notFound } from "next/navigation";
import { connection } from "next/server";
import type { ReactElement } from "react";
import { ChatThread } from "@/app/(app)/c/[communityId]/requests/[requestId]/chat/chat-thread";
import { chatRouteParamsSchema } from "@/lib/validation/message";
import { requireUser } from "@/server/auth/session";
import { listMessages } from "@/server/dal/messages";

/**
 * The participant-only part of the chat page (US-9 AC1, AC2).
 *
 * 1. The route params are validated (strict), and the session user is
 *    resolved on the server (or redirected to sign-in).
 * 2. `listMessages` authorizes in the query itself: the viewer must be the
 *    request's borrower or the item's owner, in this community, and still a
 *    member. Anything else renders not-found, identical for every denial.
 *    (The JSON endpoints answer 403; a page can't set its status after
 *    streaming starts, and not-found reveals nothing.) Community admins get no
 *    special access.
 * Reading here never marks anything read: the client does that after the
 * thread is on screen, so a prefetch or re-render can't clear the count.
 * Per-user data on every request: no "use cache"; inside `<Suspense>`.
 */
export async function ChatContent({ params }: { params: Promise<unknown> }): Promise<ReactElement> {
  await connection();
  const parsed = chatRouteParamsSchema.safeParse(await params);
  if (!parsed.success) {
    notFound();
  }
  const { communityId, requestId } = parsed.data;
  const user = await requireUser(`/c/${communityId}/requests/${requestId}/chat`);

  const result = await listMessages({ id: user.id }, { communityId, requestId });
  if (result.status !== "ok") {
    notFound();
  }

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">{result.itemTitle}</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Conversation with {result.otherPartyName ?? "a member"}
        </p>
      </header>
      <ChatThread
        communityId={communityId}
        requestId={requestId}
        initialMessages={result.messages.map((message) => ({ ...message, createdAt: message.createdAt.toISOString() }))}
        initialWritable={result.writable}
      />
    </div>
  );
}
