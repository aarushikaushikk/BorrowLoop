import type { ReactElement } from "react";

// US-4 (#10): the member-only part of /c/[communityId]/search.
//
// RED stub: signature only. The page content arrives in the GREEN step.

export async function SearchContent(props: {
  params: Promise<unknown>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<ReactElement> {
  void props;
  throw new Error("not implemented");
}
