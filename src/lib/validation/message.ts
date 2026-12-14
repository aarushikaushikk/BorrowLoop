// Chat message validation (US-9 #22) shared by the server and the browser.
// No secrets or server-only imports belong here.

import { z } from "zod";
import { communityIdSchema } from "@/lib/validation/community";

export const MESSAGE_MAX_LENGTH = 1000;

/** A validated message body: trimmed, 1–1,000 characters. */
export type MessageInput = { body: string };

/**
 * Route params of a chat page or endpoint. Strict, like every other schema
 * here. A request ID has the same opaque ID format as a community ID.
 */
export const chatRouteParamsSchema = z.strictObject({
  communityId: communityIdSchema,
  requestId: communityIdSchema,
});

/**
 * 1–1,000 characters after trimming, counted as characters (code points), so
 * an emoji counts once. Whitespace-only input trims to empty and fails.
 */
const bodySchema = z
  .string()
  .trim()
  .refine((value) => value.length > 0, "empty")
  .refine((value) => Array.from(value).length <= MESSAGE_MAX_LENGTH, "too long");

/**
 * Strict: a client-supplied `senderId`, `requestId`, `status` or timestamp is
 * rejected rather than ignored, so it can't be confused with values the
 * server derives.
 */
const messageSchema = z.strictObject({ body: bodySchema });
const messagesQuerySchema = z.strictObject({ after: communityIdSchema.optional() });
const markReadSchema = z.strictObject({ messageId: communityIdSchema });

/** Validates a post body `{ body }`, or returns `null`. */
export function parseMessageInput(input: unknown): MessageInput | null {
  const parsed = messageSchema.safeParse(input);
  return parsed.success ? parsed.data : null;
}

/** Validates polling query params `{ after?: <message id> }`, or returns `null`. */
export function parseMessagesQuery(input: unknown): { after?: string } | null {
  const parsed = messagesQuerySchema.safeParse(input);
  return parsed.success ? parsed.data : null;
}

/** Validates a mark-read body `{ messageId }`, or returns `null`. */
export function parseMarkReadInput(input: unknown): { messageId: string } | null {
  const parsed = markReadSchema.safeParse(input);
  return parsed.success ? parsed.data : null;
}
