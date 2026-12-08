"use server";

/** The result of marking notifications read. */
export type MarkNotificationsReadResult = { status: "done" } | { status: "error"; message: string };

// RED stub (#57 step 4): not implemented yet.
export async function markNotificationsReadAction(_upTo: unknown): Promise<MarkNotificationsReadResult> {
  return { status: "error", message: "" };
}
