import Link from "next/link";
import type { ReactElement } from "react";
import { communityParamsSchema } from "@/lib/validation/community";

/**
 * A nav link to a page of the community named by the route params (US-2): the
 * community page itself (`""`) or one of its subpages.
 *
 * Builds the URL from the validated params, and renders nothing for an invalid
 * ID or unexpected params rather than linking somewhere else. The page it
 * links to checks access. Awaits the route params, so it must sit inside
 * `<Suspense>`.
 */
export async function CommunitySubpageLink({
  params,
  subpath,
  label,
}: {
  params: Promise<unknown>;
  subpath: "" | "/my-listings" | "/loans";
  label: string;
}): Promise<ReactElement | null> {
  const parsed = communityParamsSchema.safeParse(await params);
  if (!parsed.success) {
    return null;
  }
  return (
    <Link
      href={`/c/${parsed.data.communityId}${subpath}`}
      className="text-sm font-medium text-emerald-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 dark:text-emerald-400"
    >
      {label}
    </Link>
  );
}
