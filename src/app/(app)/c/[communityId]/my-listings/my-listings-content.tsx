import type { ReactElement } from "react";

/**
 * The member-only part of /c/[communityId]/my-listings.
 *
 * RED placeholder (Task 7): renders an empty container.
 */
export async function MyListingsContent({ params }: { params: Promise<unknown> }): Promise<ReactElement> {
  void params;
  return <div />;
}
