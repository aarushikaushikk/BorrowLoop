// Prohibited-item categories (team decision, #7). Client-safe: no secrets or
// server-only imports. Older listings may still carry one of these codes in
// Item.flagReason; new code no longer writes that column.

/** Item categories that may not be listed (team decision, #7). */
export const PROHIBITED_ITEM_CODES = [
  "WEAPON", // including replicas and ammunition
  "DRUGS", // including paraphernalia
  "ALCOHOL_TOBACCO", // including vapes
  "PRESCRIPTION_MEDS",
  "HAZARDOUS",
  "ADULT",
  "ID_DOCUMENTS", // ID cards and other personal documents
] as const;

export type ProhibitedItemCode = (typeof PROHIBITED_ITEM_CODES)[number];
