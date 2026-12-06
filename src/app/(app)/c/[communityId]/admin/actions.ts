"use server";

/** The result shown after an admin approves or rejects a listing. */
export type ReviewListingState =
  | { status: "idle" }
  | { status: "error"; message: string }
  | { status: "done"; decision: "approve" | "reject" };

/**
 * Records a community admin's decision on a listing awaiting review.
 *
 * RED placeholder (Task 5): does nothing.
 */
export async function reviewListingAction(
  previousState: ReviewListingState,
  formData: FormData,
): Promise<ReviewListingState> {
  void formData;
  return previousState;
}
