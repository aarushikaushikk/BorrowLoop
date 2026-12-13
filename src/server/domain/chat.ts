import "server-only";
import { isTerminalLoanState, type LoanState } from "@/server/domain/loan-lifecycle";

// Pure chat rules (US-9 #22). No I/O.

/** Stored statuses, as plain strings so this module stays free of I/O. */
export type ChatStatuses = {
  requestStatus: "PENDING" | "APPROVED" | "DECLINED" | "CANCELLED";
  /** The loan's stored status once the request was approved, else null. */
  loanStatus: "ACTIVE" | "PICKED_UP" | "OVERDUE" | "RETURNED" | "CANCELLED" | null;
};

const STATE_OF_LOAN_STATUS = {
  ACTIVE: "APPROVED",
  PICKED_UP: "PICKED_UP",
  // Legacy and never written: overdue is computed, and reads as picked up.
  OVERDUE: "PICKED_UP",
  RETURNED: "RETURNED",
  CANCELLED: "CANCELLED",
} as const satisfies Record<NonNullable<ChatStatuses["loanStatus"]>, LoanState>;

const STATE_OF_REQUEST_STATUS = {
  PENDING: "REQUESTED",
  APPROVED: "APPROVED",
  DECLINED: "DECLINED",
  CANCELLED: "CANCELLED",
} as const satisfies Record<ChatStatuses["requestStatus"], LoanState>;

/** The lifecycle state of a conversation: the loan's state once it exists, else the request's. */
export function chatStateOf(statuses: ChatStatuses): LoanState {
  return statuses.loanStatus ? STATE_OF_LOAN_STATUS[statuses.loanStatus] : STATE_OF_REQUEST_STATUS[statuses.requestStatus];
}

/** Whether new messages are allowed: false in the terminal states (Returned, Declined, Cancelled). */
export function isChatWritable(state: LoanState): boolean {
  return !isTerminalLoanState(state);
}
