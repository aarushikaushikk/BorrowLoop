"use client";

import { useEffect, useRef } from "react";
import { markNotificationsReadAction } from "@/app/(app)/notifications/actions";

/**
 * Marks the user's notifications read, up to `upTo`, once the page is open in
 * the browser (#57). It runs in an effect, never during a server render, so a
 * prefetch can't mark anything. The ref keeps it to one call per `upTo`, even
 * when StrictMode runs effects twice. Renders nothing.
 */
export function MarkNotificationsRead({ upTo }: { upTo: string }): null {
  const sentFor = useRef<string | null>(null);

  useEffect(() => {
    if (sentFor.current === upTo) {
      return;
    }
    sentFor.current = upTo;
    // A failure just leaves them unread; the next visit tries again.
    void markNotificationsReadAction(upTo);
  }, [upTo]);

  return null;
}
