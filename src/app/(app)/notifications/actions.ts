"use server";

import { z } from "zod";
import { NOTIFICATIONS_PATH } from "@/lib/auth/routes";
import { requireUser } from "@/server/auth/session";
import { markNotificationsRead } from "@/server/dal/notifications";

/** The result of marking notifications read. */
export type MarkNotificationsReadResult = { status: "done" } | { status: "error"; message: string };

const MARK_READ_FAILED_MESSAGE = "We couldn't update your notifications.";

/** A full ISO 8601 date-time in UTC, such as the newest notification's `createdAt`. */
const upToSchema = z.iso.datetime();

/**
 * Marks the signed-in user's notifications read, up to `upTo` (#57). Called by
 * the notifications page once it's open in the browser.
 *
 * Server Actions are public POST endpoints, so this checks everything itself:
 * 1. The session (`requireUser`); signed-out callers are redirected to sign-in.
 * 2. `upTo` is validated with Zod as an ISO date-time. Anything else gets the
 *    generic error without touching the database.
 * 3. The data layer only ever updates the session user's own notifications.
 * It doesn't refresh the open page: that would re-render it with everything
 * read and hide the "New" labels the user just opened it to see. The next page
 * load (including the nav count) reads the new state. Errors return the
 * generic message, never internal details.
 */
export async function markNotificationsReadAction(upTo: unknown): Promise<MarkNotificationsReadResult> {
  const user = await requireUser(NOTIFICATIONS_PATH);

  const parsed = upToSchema.safeParse(upTo);
  if (!parsed.success) {
    return { status: "error", message: MARK_READ_FAILED_MESSAGE };
  }

  try {
    await markNotificationsRead({ id: user.id }, new Date(parsed.data));
  } catch {
    return { status: "error", message: MARK_READ_FAILED_MESSAGE };
  }

  return { status: "done" };
}
