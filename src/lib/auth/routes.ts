import { parseCallbackUrl } from "@/lib/validation/auth";
import { itemRouteParamsSchema } from "@/lib/validation/availability";
import { communityParamsSchema } from "@/lib/validation/community";

export const SIGN_IN_PATH = "/sign-in";
export const COMMUNITIES_PATH = "/communities";
export const NOTIFICATIONS_PATH = "/notifications";

/**
 * The path of a community page (`/c/<id><subpath>`) built from untrusted
 * route params, for use as a sign-in return path. Falls back to
 * /communities when the community ID isn't valid.
 */
export function communityPathFor(
  params: unknown,
  subpath: "" | "/admin" | "/items/new" | "/my-listings" | "/loans" | "/search" = "",
): string {
  const parsed = communityParamsSchema.safeParse(params);
  return parsed.success ? `/c/${parsed.data.communityId}${subpath}` : COMMUNITIES_PATH;
}

/**
 * The path of an item page (`/c/<communityId>/items/<itemId>`) built from
 * untrusted params, for links and sign-in return paths. Falls back to
 * /communities when the params aren't valid, including extra keys (strict).
 */
export function itemPathFor(params: unknown): string {
  const parsed = itemRouteParamsSchema.safeParse(params);
  return parsed.success ? `/c/${parsed.data.communityId}/items/${parsed.data.itemId}` : COMMUNITIES_PATH;
}

/**
 * The sign-in URL that returns to `callbackPath` afterwards. Unsafe
 * destinations fall back to the default (see `parseCallbackUrl`).
 */
export function signInPathFor(callbackPath: unknown): string {
  return `${SIGN_IN_PATH}?callbackUrl=${encodeURIComponent(parseCallbackUrl(callbackPath))}`;
}

/**
 * The chat page of a borrow request (US-9 #22): `/c/<communityId>/requests/<requestId>/chat`.
 * Both IDs are validated (the same opaque ID format), so it can't be used to
 * build an off-site or path-traversal link. Falls back to /communities.
 */
export function chatPathFor(communityId: unknown, requestId: unknown): string {
  const community = communityParamsSchema.safeParse({ communityId });
  const request = communityParamsSchema.safeParse({ communityId: requestId });
  return community.success && request.success
    ? `/c/${community.data.communityId}/requests/${request.data.communityId}/chat`
    : COMMUNITIES_PATH;
}
