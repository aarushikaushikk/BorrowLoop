import "server-only";
import { chatRouteParamsSchema } from "@/lib/validation/message";
import { getCurrentUser, type CurrentUser } from "@/server/auth/session";

// Shared pieces of the chat route handlers (US-9 #22). Private conversations
// are never cacheable, and no response carries internal detail.

export type ChatRouteContext = { params: Promise<{ communityId: string; requestId: string }> };

const NO_STORE = { "Cache-Control": "no-store" } as const;

export function json(body: unknown, status: number): Response {
  return Response.json(body, { status, headers: NO_STORE });
}

/** One body for every denial, so nothing reveals whether a request or community exists. */
export const forbidden = (): Response => json({ error: "Forbidden" }, 403);
export const badRequest = (): Response => json({ error: "Invalid request" }, 400);
export const serverError = (): Response => json({ error: "Something went wrong" }, 500);

export type ChatRequestContext =
  | { ok: true; user: CurrentUser; communityId: string; requestId: string }
  | { ok: false; response: Response };

/**
 * Authenticates the caller from the session (401 without one) and validates
 * the path IDs (the same 403 as any denial when they're malformed). Authorization
 * proper (participant, community, membership) happens in the data layer's queries.
 */
export async function resolveChatRequest(context: ChatRouteContext): Promise<ChatRequestContext> {
  const user = await getCurrentUser();
  if (!user) {
    return { ok: false, response: json({ error: "Unauthorized" }, 401) };
  }
  const params = chatRouteParamsSchema.safeParse(await context.params);
  if (!params.success) {
    return { ok: false, response: forbidden() };
  }
  return { ok: true, user, ...params.data };
}

/**
 * Parses a JSON request body, or returns `undefined` when the request isn't
 * `application/json` or isn't valid JSON. Requiring the content type means a
 * cross-site HTML form (which can only send form or text content types) can't
 * produce an accepted body, on top of the session cookie's SameSite setting.
 */
export async function readJson(request: Request): Promise<unknown> {
  if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) {
    return undefined;
  }
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}
