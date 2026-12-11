import { createHash, timingSafeEqual } from "node:crypto";
import { sendDueTomorrowReminders } from "@/server/dal/loan-reminders";

// The daily scheduler endpoint for US-6 AC2 (#12). Vercel Cron calls it once
// a day (vercel.json) with `Authorization: Bearer <CRON_SECRET>`. It has no
// session, so the proxy lets this exact path through (proxy-rules.ts) and
// this handler authenticates every request itself, before any database work.
// Reading the request headers keeps it dynamic: it's never prerendered or
// cached.

/** Compares two strings in constant time, whatever their lengths. */
function safeEqual(a: string, b: string): boolean {
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(a), digest(b));
}

/** Whether the request carries the configured secret. Refuses everything when none is configured. */
function isAuthorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return false;
  }
  return safeEqual(request.headers.get("authorization") ?? "", `Bearer ${secret}`);
}

export async function GET(request: Request): Promise<Response> {
  if (!isAuthorized(request)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const sent = await sendDueTomorrowReminders(new Date());
    return Response.json({ sent });
  } catch {
    // No internal details in the response.
    return Response.json({ error: "The reminder run failed." }, { status: 500 });
  }
}
