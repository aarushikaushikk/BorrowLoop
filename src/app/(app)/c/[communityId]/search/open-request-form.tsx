"use client";

import type { ReactElement } from "react";

// US-4 AC3 (#10): "Post an open request" when search found nothing.
//
// RED stub: props only. The form arrives in the GREEN step.

export type OpenRequestFormProps = {
  communityId: string;
  /** Filled in from the search text. */
  defaultDescription: string;
  /** Filled in from the searched dates ("YYYY-MM-DD"), if any. */
  startDate: string | null;
  endDate: string | null;
};

export function OpenRequestForm(props: OpenRequestFormProps): ReactElement {
  void props;
  throw new Error("not implemented");
}
