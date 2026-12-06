import type { ReactElement } from "react";

/**
 * A link to a page of the community named by the route params.
 *
 * RED placeholder: renders nothing.
 */
export async function CommunitySubpageLink({
  params,
  subpath,
  label,
}: {
  params: Promise<unknown>;
  subpath: "" | "/my-listings";
  label: string;
}): Promise<ReactElement | null> {
  void params;
  void subpath;
  void label;
  return null;
}
