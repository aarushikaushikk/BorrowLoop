"use server";

/** The result shown by a pending request's "Approve" button. */
export type ApproveLoanRequestState =
  | { status: "idle" }
  | { status: "error"; message: string }
  | { status: "approved" };

/** The result shown by a pending request's "Decline" button. */
export type DeclineLoanRequestState =
  | { status: "idle" }
  | { status: "error"; message: string }
  | { status: "declined" };

/** RED placeholder (cycle 3): does nothing and stays idle. */
export async function approveLoanRequestAction(
  _previousState: ApproveLoanRequestState,
  _formData: FormData,
): Promise<ApproveLoanRequestState> {
  return { status: "idle" };
}

/** RED placeholder (cycle 3): does nothing and stays idle. */
export async function declineLoanRequestAction(
  _previousState: DeclineLoanRequestState,
  _formData: FormData,
): Promise<DeclineLoanRequestState> {
  return { status: "idle" };
}
