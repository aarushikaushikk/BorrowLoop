import type { ReactElement } from "react";

// RED stub: the signature only. The behavior arrives in the GREEN step.

/** The member-only part of /c/[communityId]/loans: the session user's loans as lender or borrower. */
export async function MyLoansContent({ params }: { params: Promise<unknown> }): Promise<ReactElement> {
  void params;
  throw new Error("not implemented");
}
