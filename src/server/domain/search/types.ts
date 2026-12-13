import "server-only";
import type { ItemCategory, ItemCondition } from "@/generated/prisma/enums";
import type { CalendarDate } from "@/lib/dates/calendar-date";

// Shared types for plain-words search (US-4 #10). No I/O.

/** An inclusive range of calendar dates ("YYYY-MM-DD"). */
export type SearchRange = { startDate: CalendarDate; endDate: CalendarDate };

/** A listing as search reads it: only fields a member may already see. */
export type SearchCandidate = {
  id: string;
  title: string;
  description: string;
  category: ItemCategory;
  condition: ItemCondition;
  createdAt: Date;
};
