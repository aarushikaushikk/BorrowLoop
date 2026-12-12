"use server";

import type { OpenRequestField } from "@/lib/validation/search";

// US-4 AC3 (#10): posting and closing open requests.
//
// RED stub: types and signatures only. The behavior arrives in the GREEN step.

/** The result shown by the "Post an open request" form. */
export type PostOpenRequestState =
  | { status: "idle" }
  | { status: "error"; message: string; fieldErrors?: Partial<Record<OpenRequestField, string>> }
  | { status: "posted" };

/** The result shown by an open request's "Close" button. */
export type CloseOpenRequestState = { status: "idle" } | { status: "error"; message: string } | { status: "closed" };

export async function postOpenRequestAction(
  _previousState: PostOpenRequestState,
  formData: FormData,
): Promise<PostOpenRequestState> {
  void formData;
  throw new Error("not implemented");
}

export async function closeOpenRequestAction(
  _previousState: CloseOpenRequestState,
  formData: FormData,
): Promise<CloseOpenRequestState> {
  void formData;
  throw new Error("not implemented");
}
