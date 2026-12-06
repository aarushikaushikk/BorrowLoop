import Link from "next/link";
import type { ReactElement } from "react";
import { communityParamsSchema } from "@/lib/validation/community";

/**
 * The "My listings" link in the community page's nav (US-2). Builds the URL
 * from the validated route params, and renders nothing for an invalid ID
 * rather than linking somewhere else. The My listings page checks access.
 * Awaits the route params, so it must sit inside `<Suspense>`.
 */
export async function MyListingsLink({ params }: { params: Promise<unknown> }): Promise<ReactElement | null> {
  const parsed = communityParamsSchema.safeParse(await params);
  if (!parsed.success) {
    return null;
  }
  return (
    <Link
      href={`/c/${parsed.data.communityId}/my-listings`}
      className="text-sm font-medium text-emerald-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 dark:text-emerald-400"
    >
      My listings
    </Link>
  );
}
