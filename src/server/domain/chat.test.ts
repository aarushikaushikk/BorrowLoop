import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { chatStateOf, isChatWritable, type ChatStatuses } from "@/server/domain/chat";
import type { LoanState } from "@/server/domain/loan-lifecycle";

// US-9 (#22) AC1 and AC5: a chat is writable while the loan is open and
// read-only once it is Returned, Declined or Cancelled. Overdue is computed
// (a legacy OVERDUE loan reads as picked up) and must stay writable.

describe("chatStateOf: the conversation's lifecycle state", () => {
  it.each<[string, ChatStatuses, LoanState]>([
    ["a pending request", { requestStatus: "PENDING", loanStatus: null }, "REQUESTED"],
    ["a declined request", { requestStatus: "DECLINED", loanStatus: null }, "DECLINED"],
    ["a cancelled request", { requestStatus: "CANCELLED", loanStatus: null }, "CANCELLED"],
    ["an approved request with an active loan", { requestStatus: "APPROVED", loanStatus: "ACTIVE" }, "APPROVED"],
    ["an approved request with a picked up loan", { requestStatus: "APPROVED", loanStatus: "PICKED_UP" }, "PICKED_UP"],
    ["an approved request with a legacy overdue loan", { requestStatus: "APPROVED", loanStatus: "OVERDUE" }, "PICKED_UP"],
    ["an approved request with a returned loan", { requestStatus: "APPROVED", loanStatus: "RETURNED" }, "RETURNED"],
    ["an approved request with a cancelled loan", { requestStatus: "APPROVED", loanStatus: "CANCELLED" }, "CANCELLED"],
  ])("maps %s", (_label, statuses, expected) => {
    expect(chatStateOf(statuses)).toBe(expected);
  });
});

describe("isChatWritable", () => {
  it.each<LoanState>(["REQUESTED", "APPROVED", "PICKED_UP"])("allows new messages in %s", (state) => {
    expect(isChatWritable(state)).toBe(true);
  });

  it.each<LoanState>(["RETURNED", "DECLINED", "CANCELLED"])("is read-only in terminal state %s", (state) => {
    expect(isChatWritable(state)).toBe(false);
  });

  it("keeps a legacy overdue loan writable, end to end", () => {
    expect(isChatWritable(chatStateOf({ requestStatus: "APPROVED", loanStatus: "OVERDUE" }))).toBe(true);
  });

  it("is read-only for every closed combination of stored statuses", () => {
    const closed: ChatStatuses[] = [
      { requestStatus: "DECLINED", loanStatus: null },
      { requestStatus: "CANCELLED", loanStatus: null },
      { requestStatus: "APPROVED", loanStatus: "RETURNED" },
      { requestStatus: "APPROVED", loanStatus: "CANCELLED" },
    ];
    for (const statuses of closed) {
      expect(isChatWritable(chatStateOf(statuses))).toBe(false);
    }
  });
});
