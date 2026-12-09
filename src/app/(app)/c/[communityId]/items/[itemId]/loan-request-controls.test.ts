import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ApproveLoanRequestState,
  DeclineLoanRequestState,
  RequestLoanState,
} from "@/app/(app)/c/[communityId]/loan-requests/actions";
import { RequestLoanForm } from "@/app/(app)/c/[communityId]/items/[itemId]/request-loan-form";
import { ReviewRequestButtons } from "@/app/(app)/c/[communityId]/items/[itemId]/review-request-buttons";
import { LOAN_REQUEST_MESSAGES } from "@/lib/validation/loan-request";

// Static-markup tests of the borrower's request form and the lender's review
// buttons. useActionState is replaced so each state (idle, pending, error,
// success) can be rendered per action. They prove the markup and which action
// each form is wired to; they do NOT prove browser behaviour (submitting,
// pending transitions, focus). That needs a manual browser check.

type AnyState = RequestLoanState | ApproveLoanRequestState | DeclineLoanRequestState;

const { useActionStateMock, requestActionMock, approveActionMock, declineActionMock, formActionMock } = vi.hoisted(
  () => ({
    useActionStateMock: vi.fn(),
    requestActionMock: vi.fn(),
    approveActionMock: vi.fn(),
    declineActionMock: vi.fn(),
    formActionMock: vi.fn(),
  }),
);

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  useActionState: useActionStateMock,
}));
vi.mock("@/app/(app)/c/[communityId]/loan-requests/actions", () => ({
  requestLoanAction: requestActionMock,
  approveLoanRequestAction: approveActionMock,
  declineLoanRequestAction: declineActionMock,
}));

const COMMUNITY_ID = "clx0community0001";
const ITEM_ID = "clx0item000000001";
const REQUEST_ID = "clx0request000001";
const TODAY = "2026-11-27";
const REQUEST_LABEL = "Dec 1 – Dec 3, 2026 from Bob";

/** Per-action [state, pending] overrides; anything not set renders idle. */
let states: Map<unknown, [AnyState, boolean]>;

function withState(action: unknown, state: AnyState, pending = false) {
  states.set(action, [state, pending]);
}

beforeEach(() => {
  states = new Map();
  useActionStateMock.mockReset();
  useActionStateMock.mockImplementation((action: unknown, initial: AnyState) => {
    const [state, pending] = states.get(action) ?? [initial, false];
    return [state, formActionMock, pending];
  });
});

/** Attributes of every `<tag …>` in the markup, in document order. */
function tags(html: string, tag: string): Record<string, string>[] {
  return [...html.matchAll(new RegExp(`<${tag}\\b([^>]*)>`, "g"))].map((match) =>
    Object.fromEntries([...match[1]!.matchAll(/([\w:-]+)(?:="([^"]*)")?/g)].map((a) => [a[1]!, a[2] ?? ""])),
  );
}

/** Visible text: tags removed and HTML entities React emits decoded. */
function text(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

/** The text content of the element with this id. */
function textById(html: string, id: string): string {
  const match = new RegExp(`<(\\w+)[^>]*\\bid="${id}"[^>]*>(.*?)</\\1>`).exec(html);
  return match ? text(match[2]!) : "";
}

/** The text of every element with this role. */
function byRole(html: string, role: string): string[] {
  return [...html.matchAll(new RegExp(`<(\\w+)[^>]*\\brole="${role}"[^>]*>(.*?)</\\1>`, "g"))].map((m) => text(m[2]!));
}

function renderRequestForm(): string {
  return renderToStaticMarkup(createElement(RequestLoanForm, { communityId: COMMUNITY_ID, itemId: ITEM_ID, today: TODAY }));
}

function renderReviewButtons(): string {
  return renderToStaticMarkup(
    createElement(ReviewRequestButtons, { communityId: COMMUNITY_ID, requestId: REQUEST_ID, requestLabel: REQUEST_LABEL }),
  );
}

describe("RequestLoanForm", () => {
  it("is wired to requestLoanAction", () => {
    renderRequestForm();
    expect(useActionStateMock).toHaveBeenCalledWith(requestActionMock, { status: "idle" });
  });

  it("submits only the server's community and item IDs and the two dates", () => {
    const html = renderRequestForm();

    expect(tags(html, "form")).toHaveLength(1);
    const inputs = tags(html, "input");
    expect(inputs.map((input) => input.name).sort()).toEqual(["communityId", "endDate", "itemId", "startDate"]);
    expect(inputs).toContainEqual(expect.objectContaining({ type: "hidden", name: "communityId", value: COMMUNITY_ID }));
    expect(inputs).toContainEqual(expect.objectContaining({ type: "hidden", name: "itemId", value: ITEM_ID }));
  });

  it.each([
    ["startDate", "Start date"],
    ["endDate", "End date"],
  ])("makes %s a required, labelled date field with today as the minimum", (name, label) => {
    const html = renderRequestForm();

    const input = tags(html, "input").find((candidate) => candidate.name === name);
    expect(input).toEqual(expect.objectContaining({ type: "date", required: "", min: TODAY }));
    expect(input?.id).toBeTruthy();
    const labelTag = tags(html, "label").find((candidate) => candidate.for === input?.id);
    expect(labelTag).toBeDefined();
    expect(text(html)).toContain(label);
    expect(text(html)).toContain("Required");
  });

  it("shows an enabled submit button when idle", () => {
    const html = renderRequestForm();

    const buttons = tags(html, "button");
    expect(buttons).toHaveLength(1);
    expect(buttons[0]).toEqual(expect.objectContaining({ type: "submit" }));
    expect(buttons[0]).not.toHaveProperty("disabled");
    expect(text(html)).toContain("Request to borrow");
  });

  it("disables the button and says it's sending while pending", () => {
    withState(requestActionMock, { status: "idle" }, true);

    const html = renderRequestForm();

    expect(tags(html, "button")[0]).toHaveProperty("disabled");
    expect(text(html)).toContain("Sending…");
  });

  it("shows the error message and marks each invalid field, linked by aria-describedby", () => {
    withState(requestActionMock, {
      status: "error",
      message: "Please fix the highlighted fields.",
      fieldErrors: { startDate: LOAN_REQUEST_MESSAGES.startDatePast },
    });

    const html = renderRequestForm();

    expect(byRole(html, "alert")).toEqual(["Please fix the highlighted fields."]);
    const start = tags(html, "input").find((input) => input.name === "startDate");
    expect(start?.["aria-invalid"]).toBe("true");
    expect(textById(html, start?.["aria-describedby"] ?? "missing")).toBe(LOAN_REQUEST_MESSAGES.startDatePast);
    const end = tags(html, "input").find((input) => input.name === "endDate");
    expect(end).not.toHaveProperty("aria-invalid");
  });

  it.each([
    ["the own-item message", "You can't borrow your own item."],
    ["the unavailable-dates message", "Those dates aren't available. Choose different dates."],
  ])("shows %s as an alert", (_label, message) => {
    withState(requestActionMock, { status: "error", message });

    expect(byRole(renderRequestForm(), "alert")).toEqual([message]);
  });

  it("confirms the request was sent, without claiming anyone was notified", () => {
    withState(requestActionMock, { status: "requested" });

    const html = renderRequestForm();

    const status = byRole(html, "status");
    expect(status).toEqual(["Request sent. The lender will review it."]);
    expect(text(html)).not.toMatch(/notif/i);
  });
});

describe("ReviewRequestButtons", () => {
  it("is wired to the approve and decline actions", () => {
    renderReviewButtons();

    expect(useActionStateMock).toHaveBeenCalledWith(approveActionMock, { status: "idle" });
    expect(useActionStateMock).toHaveBeenCalledWith(declineActionMock, { status: "idle" });
  });

  it("renders two forms, each carrying only the community ID and the request ID", () => {
    const html = renderReviewButtons();

    expect(tags(html, "form")).toHaveLength(2);
    const inputs = tags(html, "input");
    expect(inputs).toHaveLength(4);
    for (const input of inputs) {
      expect(input.type).toBe("hidden");
      expect(["communityId", "requestId"]).toContain(input.name);
    }
    expect(inputs.filter((input) => input.name === "requestId").map((input) => input.value)).toEqual([REQUEST_ID, REQUEST_ID]);
    expect(inputs.filter((input) => input.name === "communityId").map((input) => input.value)).toEqual([
      COMMUNITY_ID,
      COMMUNITY_ID,
    ]);
  });

  it("labels each button with the request it acts on, for screen readers", () => {
    const html = renderReviewButtons();

    expect(text(html)).toContain(`Approve request ${REQUEST_LABEL}`);
    expect(text(html)).toContain(`Decline request ${REQUEST_LABEL}`);
  });

  it.each([
    ["approve", () => approveActionMock, "Approving…"],
    ["decline", () => declineActionMock, "Declining…"],
  ])("disables both buttons and shows progress while %s is pending", (_label, action, progress) => {
    withState(action(), { status: "idle" }, true);

    const html = renderReviewButtons();

    const buttons = tags(html, "button");
    expect(buttons).toHaveLength(2);
    for (const button of buttons) expect(button).toHaveProperty("disabled");
    expect(text(html)).toContain(progress);
  });

  it.each([
    ["approve", () => approveActionMock, "Those dates are no longer available, so this request can't be approved."],
    ["decline", () => declineActionMock, "We couldn't decline that request. Refresh the page and try again."],
  ])("shows the %s error as an alert", (_label, action, message) => {
    withState(action(), { status: "error", message });

    expect(byRole(renderReviewButtons(), "alert")).toEqual([message]);
  });
});
