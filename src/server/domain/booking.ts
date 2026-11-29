import "server-only";

// Pure booking rules for loan requests (US-5). No I/O, so they can be unit
// tested directly. The data layer loads the item's unavailable ranges inside
// a locked transaction and asks these functions for the decision.

/**
 * An inclusive range of whole days, as `@db.Date` values (JavaScript Dates at
 * UTC midnight). `startDate` must be on or before `endDate`.
 */
export type DayRange = { startDate: Date; endDate: Date };

/**
 * - `ok`: the request may be created.
 * - `own_item`: the requester owns the item (users can't borrow their own items).
 * - `unavailable`: the range overlaps a blocked range or a reserved loan.
 */
export type LoanRequestDecision = "ok" | "own_item" | "unavailable";

/** RED placeholder (cycle 1): always reports no overlap. */
export function rangesOverlap(_a: DayRange, _b: DayRange): boolean {
  return false;
}

/** RED placeholder (cycle 1): always reports no conflict. */
export function hasConflict(_range: DayRange, _unavailable: readonly DayRange[]): boolean {
  return false;
}

/** RED placeholder (cycle 1): always allows the request. */
export function decideLoanRequest(_input: {
  requesterId: string;
  ownerId: string;
  range: DayRange;
  unavailable: readonly DayRange[];
}): LoanRequestDecision {
  return "ok";
}
