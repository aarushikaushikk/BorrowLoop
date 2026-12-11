"use client";

import type { ReactElement } from "react";
import type { LoanTransitionAction } from "@/server/dal/loans";

// RED stub: the signature only. The behavior arrives in the GREEN step.

/** One pickup, return or cancel button for a loan. The server decides whether the user may act. */
export function LoanActionButton(props: {
  communityId: string;
  loanId: string;
  action: LoanTransitionAction;
  itemTitle: string;
}): ReactElement | null {
  void props;
  return null;
}
