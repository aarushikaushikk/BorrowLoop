import { parseMarkReadInput } from "@/lib/validation/message";
import { badRequest, forbidden, json, readJson, resolveChatRequest, serverError, type ChatRouteContext } from "@/server/chat/http";
import { markConversationRead } from "@/server/dal/messages";

/**
 * POST `{ messageId }`: moves the session user's own read marker forward to
 * that message (US-9 AC6). There is no way to name another user: the marker
 * always belongs to the session user.
 */
export async function POST(request: Request, context: ChatRouteContext): Promise<Response> {
  try {
    const resolved = await resolveChatRequest(context);
    if (!resolved.ok) return resolved.response;

    const input = parseMarkReadInput(await readJson(request));
    if (!input) return badRequest();

    const result = await markConversationRead(
      { id: resolved.user.id },
      { communityId: resolved.communityId, requestId: resolved.requestId, messageId: input.messageId },
    );
    return result === "ok" ? json({ ok: true }, 200) : forbidden();
  } catch {
    return serverError();
  }
}
