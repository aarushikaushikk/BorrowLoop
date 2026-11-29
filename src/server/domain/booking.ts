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

/**
 * Throws a RangeError for an invalid Date or a start after the end. Callers
 * validate input first, so either one is a programming or data error, not a
 * user mistake.
 */
export function assertValidDayRange(range: DayRange): void {
  const start = range.startDate.getTime();
  const end = range.endDate.getTime();
  if (Number.isNaN(start) || Number.isNaN(end)) {
    throw new RangeError("Invalid Date in day range");
  }
  if (start > end) {
    throw new RangeError("Day range starts after it ends");
  }
}

/**
 * Whether two inclusive day ranges share at least one day:
 * `a.start ≤ b.end && b.start ≤ a.end`. A range ending on the day another
 * starts overlaps it; adjacent days don't. Dates are compared by value.
 */
export function rangesOverlap(a: DayRange, b: DayRange): boolean {
  assertValidDayRange(a);
  assertValidDayRange(b);
  return a.startDate.getTime() <= b.endDate.getTime() && b.startDate.getTime() <= a.endDate.getTime();
}

/**
 * Whether `range` overlaps any of the `unavailable` ranges. `range` is
 * validated first, even when there is nothing to compare it against.
 */
export function hasConflict(range: DayRange, unavailable: readonly DayRange[]): boolean {
  assertValidDayRange(range);
  return unavailable.some((blocked) => rangesOverlap(range, blocked));
}

/**
 * Decides whether a loan request may be created.
 *
 * The range is validated first (a RangeError for an invalid one, whoever is
 * asking). Then ownership is checked, so an owner requesting their own item
 * gets `own_item` whatever the dates are. Otherwise the request is
 * `unavailable` when it overlaps any blocked range or reserved loan, and `ok`
 * when it doesn't.
 */
export function decideLoanRequest(input: {
  requesterId: string;
  ownerId: string;
  range: DayRange;
  unavailable: readonly DayRange[];
}): LoanRequestDecision {
  assertValidDayRange(input.range);
  if (input.requesterId === input.ownerId) {
    return "own_item";
  }
  return hasConflict(input.range, input.unavailable) ? "unavailable" : "ok";
}
