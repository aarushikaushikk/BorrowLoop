import { parseMessageInput, parseMessagesQuery } from "@/lib/validation/message";
import { badRequest, forbidden, json, readJson, resolveChatRequest, serverError, type ChatRouteContext } from "@/server/chat/http";
import { listMessages, postMessage, type ChatMessage } from "@/server/dal/messages";

/** Exactly the fields a participant may see: built field by field, so nothing else can leak through. */
function publicMessage(message: ChatMessage) {
  return {
    id: message.id,
    mine: message.mine,
    senderName: message.senderName,
    body: message.body,
    createdAt: message.createdAt.toISOString(),
  };
}

// Loan chat endpoints (US-9 #22). Route handlers aren't covered by the proxy's
// community check, so each one authenticates and authorizes itself, and the
// data layer re-checks participation and membership inside its queries.
// Non-participants get 403 (AC2). The user always comes from the session.

/** GET: the thread, or only what's new after `?after=<message id>` (polling, AC3). */
export async function GET(request: Request, context: ChatRouteContext): Promise<Response> {
  try {
    const resolved = await resolveChatRequest(context);
    if (!resolved.ok) return resolved.response;

    const query = parseMessagesQuery(Object.fromEntries(new URL(request.url).searchParams));
    if (!query) return badRequest();

    const result = await listMessages(
      { id: resolved.user.id },
      { communityId: resolved.communityId, requestId: resolved.requestId, after: query.after },
    );
    if (result.status !== "ok") return forbidden();

    return json(
      {
        messages: result.messages.map(publicMessage),
        state: result.state,
        writable: result.writable,
        itemTitle: result.itemTitle,
        otherPartyName: result.otherPartyName,
      },
      200,
    );
  } catch {
    return serverError();
  }
}

/** POST `{ body }`: sends a message as the session user (AC4: 1–1,000 characters; AC5: refused when closed). */
export async function POST(request: Request, context: ChatRouteContext): Promise<Response> {
  try {
    const resolved = await resolveChatRequest(context);
    if (!resolved.ok) return resolved.response;

    const input = parseMessageInput(await readJson(request));
    if (!input) return badRequest();

    const result = await postMessage(
      { id: resolved.user.id },
      { communityId: resolved.communityId, requestId: resolved.requestId, body: input.body },
    );
    if (result.status === "forbidden") return forbidden();
    if (result.status === "read_only") return json({ error: "This conversation is closed" }, 409);

    return json({ message: publicMessage(result.message) }, 201);
  } catch {
    return serverError();
  }
}
