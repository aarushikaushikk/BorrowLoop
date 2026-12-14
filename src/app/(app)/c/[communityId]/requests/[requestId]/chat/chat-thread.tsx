"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactElement } from "react";
import { mergeMessages } from "@/lib/chat/merge-messages";
import { CHAT_POLL_INTERVAL_MS, createPoller } from "@/lib/chat/poller";
import { MESSAGE_MAX_LENGTH } from "@/lib/validation/message";

export type ChatMessageView = { id: string; mine: boolean; senderName: string | null; body: string; createdAt: string };

type Props = {
  communityId: string;
  requestId: string;
  initialMessages: ChatMessageView[];
  initialWritable: boolean;
};

/**
 * The live thread (US-9 AC3–AC5). Polls the guarded JSON endpoint every few
 * seconds without a reload; one poll at a time (see `createPoller`), and the
 * timer and any in-flight request are cancelled on unmount. Message text is
 * rendered as React text nodes (never HTML). The composer is hidden when the
 * thread is read-only; the server enforces that regardless.
 */
export function ChatThread({ communityId, requestId, initialMessages, initialWritable }: Props): ReactElement {
  const [messages, setMessages] = useState(initialMessages);
  const [writable, setWritable] = useState(initialWritable);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const lastIdRef = useRef<string | undefined>(initialMessages.at(-1)?.id);
  const markedRef = useRef<string | undefined>(undefined);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const base = `/api/c/${encodeURIComponent(communityId)}/requests/${encodeURIComponent(requestId)}/messages`;

  const markRead = useCallback(
    async (messageId: string | undefined, signal?: AbortSignal) => {
      if (!messageId || markedRef.current === messageId) return;
      markedRef.current = messageId;
      try {
        await fetch(`${base}/read`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messageId }),
          signal,
        });
      } catch {
        markedRef.current = undefined; // retry on the next poll
      }
    },
    [base],
  );

  useEffect(() => {
    abortRef.current = new AbortController();
    const { signal } = abortRef.current;
    const poller = createPoller({
      intervalMs: CHAT_POLL_INTERVAL_MS,
      poll: async () => {
        try {
          const query = lastIdRef.current ? `?after=${encodeURIComponent(lastIdRef.current)}` : "";
          const response = await fetch(`${base}${query}`, { cache: "no-store", signal });
          if (response.status === 403) {
            setError("You can't view this conversation.");
            poller.stop();
            return;
          }
          if (!response.ok) return;
          const data = (await response.json()) as { messages: ChatMessageView[]; writable: boolean };
          if (signal.aborted) return;
          setWritable(data.writable);
          if (data.messages.length > 0) {
            lastIdRef.current = data.messages.at(-1)?.id ?? lastIdRef.current;
            setMessages((current) => mergeMessages(current, data.messages));
          }
          await markRead(lastIdRef.current, signal);
        } catch {
          // Offline or aborted: try again on the next tick.
        }
      },
    });
    poller.start();
    return () => {
      poller.stop();
      abortRef.current?.abort();
    };
  }, [base, markRead]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = draft.trim();
    if (body.length === 0 || sending) return;
    setSending(true);
    setError(null);
    try {
      const response = await fetch(base, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body }),
      });
      if (response.status === 201) {
        const data = (await response.json()) as { message: ChatMessageView };
        // The polling cursor is not moved here: a message from the other
        // person may have arrived before this one, and the next poll must
        // still fetch it. The poll returns this message again; it's deduped.
        setMessages((current) => mergeMessages(current, [data.message]));
        setDraft("");
      } else if (response.status === 409) {
        setWritable(false);
        setError("This conversation is closed, so new messages can't be sent.");
      } else if (response.status === 400) {
        setError(`Messages must be 1 to ${MESSAGE_MAX_LENGTH} characters.`);
      } else {
        setError("We couldn't send that message. Try again.");
      }
    } catch {
      setError("We couldn't send that message. Check your connection and try again.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <ol
        aria-label="Messages"
        aria-live="polite"
        className="flex max-h-[28rem] min-h-40 flex-col gap-2 overflow-y-auto rounded-2xl border border-black/10 p-4 dark:border-white/15"
      >
        {messages.length === 0 ? (
          <li className="text-sm text-zinc-600 dark:text-zinc-400">No messages yet.</li>
        ) : (
          messages.map((message) => (
            <li
              key={message.id}
              className={`flex max-w-[85%] flex-col gap-0.5 rounded-xl px-3 py-2 text-sm ${
                message.mine
                  ? "self-end bg-emerald-100 text-emerald-950 dark:bg-emerald-900/50 dark:text-emerald-50"
                  : "self-start bg-zinc-100 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100"
              }`}
            >
              <span className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                {message.mine ? "You" : (message.senderName ?? "A member")} ·{" "}
                <time dateTime={message.createdAt}>{new Date(message.createdAt).toLocaleString()}</time>
              </span>
              <span className="whitespace-pre-wrap break-words">{message.body}</span>
            </li>
          ))
        )}
        <div ref={endRef} />
      </ol>

      {error ? (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {error}
        </p>
      ) : null}

      {writable ? (
        <form onSubmit={onSubmit} className="flex flex-col gap-2">
          <label htmlFor="chat-message" className="text-sm font-medium">
            Message
          </label>
          <textarea
            id="chat-message"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            maxLength={MESSAGE_MAX_LENGTH}
            rows={3}
            className="rounded-xl border border-black/15 bg-transparent p-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 dark:border-white/20"
          />
          <div className="flex items-center justify-between gap-4">
            <span className="text-xs text-zinc-600 dark:text-zinc-400">
              {draft.length}/{MESSAGE_MAX_LENGTH}
            </span>
            <button
              type="submit"
              disabled={sending || draft.trim().length === 0}
              className="h-9 rounded-full bg-emerald-700 px-4 text-sm font-medium text-white transition-colors hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:opacity-60"
            >
              Send
            </button>
          </div>
        </form>
      ) : (
        <p className="rounded-xl bg-zinc-100 p-3 text-sm text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
          This conversation is closed. You can still read it, but new messages can&apos;t be sent.
        </p>
      )}
    </div>
  );
}
