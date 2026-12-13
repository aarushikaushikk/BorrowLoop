import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { listItems } from "@/test/markup";
import type { CommunityAccessResult } from "@/server/auth/guards";
import type { LoanTransitionAction, MyLoan } from "@/server/dal/loans";
import type { TrustScore } from "@/server/domain/trust-score";

// connection() only works inside a real Next.js request; it is a no-op here.
const { connectionMock } = vi.hoisted(() => ({ connectionMock: vi.fn(async () => {}) }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: connectionMock,
}));

const { getCommunityAccessMock, listMyLoansMock, getTrustScoresMock, notFoundMock } = vi.hoisted(() => ({
  getCommunityAccessMock: vi.fn<
    (input: { params: unknown; level: "member" | "admin"; callbackPath: string }) => Promise<{
      user: { id: string; name: string | null; image: string | null };
      access: CommunityAccessResult;
    }>
  >(),
  listMyLoansMock: vi.fn<(user: { id: string }, communityId: string, now: Date) => Promise<MyLoan[]>>(),
  getTrustScoresMock:
    vi.fn<(viewer: { id: string }, communityId: string, userIds: string[]) => Promise<Map<string, TrustScore>>>(),
  notFoundMock: vi.fn((): never => {
    throw new Error("NEXT_HTTP_ERROR_FALLBACK;404");
  }),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth/community-access", () => ({ getCommunityAccess: getCommunityAccessMock }));
vi.mock("@/server/dal/loans", () => ({ listMyLoans: listMyLoansMock }));
const { getUnreadCountsMock } = vi.hoisted(() => ({
  getUnreadCountsMock: vi.fn<(user: { id: string }, communityId: string, requestIds: string[]) => Promise<Map<string, number>>>(),
}));
vi.mock("@/server/dal/messages", () => ({ getUnreadCounts: getUnreadCountsMock }));
vi.mock("@/server/dal/ratings", () => ({ getTrustScores: getTrustScoresMock }));
vi.mock("next/navigation", () => ({ notFound: notFoundMock }));
// The client button, replaced by a marker that shows which action it offers.
vi.mock("@/app/(app)/c/[communityId]/loans/loan-action-button", () => ({
  LoanActionButton: ({ loanId, action }: { loanId: string; action: LoanTransitionAction }) =>
    createElement("span", { "data-loan-action": action, "data-loan-id": loanId }),
}));

// The client rating form, replaced by a marker naming its loan.
vi.mock("@/app/(app)/c/[communityId]/loans/rate-loan-form", () => ({
  RateLoanForm: ({ loanId }: { loanId: string }) => createElement("span", { "data-rate-loan": loanId }),
}));

import { MyLoansContent } from "@/app/(app)/c/[communityId]/loans/my-loans-content";

// US-6 (#12): "My loans" shows each loan to both participants, with the
// lifecycle controls the session user may use (AC1) and an overdue marker
// for both sides (AC3).

const COMMUNITY_ID = "clx0community0001";
const AUTHORIZED_COMMUNITY_ID = "clx0authorized001";
const SESSION_USER = { id: "session-user-id", name: "Lee", image: null };
const ALLOW = { decision: "allow", communityId: AUTHORIZED_COMMUNITY_ID } as const;

function loan(overrides: Partial<MyLoan> = {}): MyLoan {
  return {
    id: "clx0loan000000001",
    requestId: "clx0request00001",
    role: "lender",
    state: "APPROVED",
    item: { id: "clx0item00000001", title: "Cordless drill" },
    otherPartyName: "Bob",
    otherPartyId: "clx0bob000000001",
    myRating: null,
    startDate: new Date("2030-06-10T00:00:00.000Z"),
    endDate: new Date("2030-06-12T00:00:00.000Z"),
    overdue: false,
    ...overrides,
  };
}

function render() {
  return MyLoansContent({ params: Promise.resolve({ communityId: COMMUNITY_ID }) }).then(renderToStaticMarkup);
}

/** Text content with tags removed and whitespace collapsed. */
function text(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function actionsIn(html: string): string[] {
  return [...html.matchAll(/data-loan-action="([^"]+)"/g)].map((match) => match[1] ?? "");
}

beforeEach(() => {
  getUnreadCountsMock.mockResolvedValue(new Map());
  getCommunityAccessMock.mockReset();
  listMyLoansMock.mockReset();
  getTrustScoresMock.mockReset();
  notFoundMock.mockClear();
  getCommunityAccessMock.mockResolvedValue({ user: SESSION_USER, access: ALLOW });
  listMyLoansMock.mockResolvedValue([]);
  getTrustScoresMock.mockResolvedValue(new Map());
});

describe("MyLoansContent access", () => {
  it("checks membership with the route params, returning to this page after sign-in", async () => {
    await render();

    expect(getCommunityAccessMock).toHaveBeenCalledWith({
      params: { communityId: COMMUNITY_ID },
      level: "member",
      callbackPath: `/c/${COMMUNITY_ID}/loans`,
    });
  });

  it.each<CommunityAccessResult>([{ decision: "not_found" }, { decision: "forbidden" }])(
    "renders not-found and reads no loans when access is %o",
    async (access) => {
      getCommunityAccessMock.mockResolvedValue({ user: SESSION_USER, access });

      await expect(render()).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
      expect(listMyLoansMock).not.toHaveBeenCalled();
    },
  );

  it("reads loans for the session user in the authorized community only", async () => {
    await render();

    expect(listMyLoansMock).toHaveBeenCalledTimes(1);
    const [user, communityId, now] = listMyLoansMock.mock.calls[0] ?? [];
    expect(user).toEqual({ id: SESSION_USER.id });
    expect(communityId).toBe(AUTHORIZED_COMMUNITY_ID);
    expect(now).toBeInstanceOf(Date);
  });
});

describe("MyLoansContent list", () => {
  it("shows an empty state when the user has no loans", async () => {
    const html = await render();

    expect(text(html)).toContain("My loans");
    expect(text(html)).toContain("You have no loans in this community yet.");
    expect(listItems(html)).toHaveLength(0);
  });

  it("shows each loan with its item, dates, the other person and the user's side", async () => {
    listMyLoansMock.mockResolvedValue([
      loan({ id: "loan-lend", role: "lender", otherPartyName: "Bob" }),
      loan({ id: "loan-borrow", role: "borrower", otherPartyName: "Lena", item: { id: "item-2", title: "Ladder" } }),
    ]);

    const [lending = "", borrowing = ""] = listItems(await render());

    expect(text(lending)).toContain("Cordless drill");
    expect(text(lending)).toContain("Lending to Bob");
    expect(text(lending)).toContain("Jun 10 – Jun 12, 2030");
    expect(text(borrowing)).toContain("Ladder");
    expect(text(borrowing)).toContain("Borrowing from Lena");
  });

  it("names a participant without a display name neutrally", async () => {
    listMyLoansMock.mockResolvedValue([loan({ otherPartyName: null })]);

    const [item = ""] = listItems(await render());

    expect(text(item)).toContain("Lending to a member");
  });

  it.each<[MyLoan["state"], string]>([
    ["APPROVED", "Approved"],
    ["PICKED_UP", "Picked up"],
    ["RETURNED", "Returned"],
    ["CANCELLED", "Cancelled"],
  ])("labels a %s loan as %s", async (state, label) => {
    listMyLoansMock.mockResolvedValue([loan({ state })]);

    const [item = ""] = listItems(await render());

    expect(text(item)).toContain(label);
  });

  it("renders titles and names as plain text, never HTML", async () => {
    listMyLoansMock.mockResolvedValue([
      loan({ item: { id: "item-1", title: "<script>alert(1)</script>" }, otherPartyName: "<b>Bob</b>" }),
    ]);

    const html = await render();

    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<b>Bob</b>");
    expect(html).toContain("&lt;script&gt;");
  });
});

describe("MyLoansContent overdue marker (AC3)", () => {
  it.each<MyLoan["role"]>(["lender", "borrower"])("marks an overdue loan as Overdue for the %s", async (role) => {
    listMyLoansMock.mockResolvedValue([loan({ role, state: "PICKED_UP", overdue: true })]);

    const [item = ""] = listItems(await render());

    expect(text(item)).toContain("Overdue");
  });

  it("doesn't mark a loan that isn't overdue", async () => {
    listMyLoansMock.mockResolvedValue([loan({ state: "PICKED_UP", overdue: false })]);

    const [item = ""] = listItems(await render());

    expect(text(item)).not.toContain("Overdue");
  });
});

describe("MyLoansContent lifecycle controls (AC1)", () => {
  it.each<[MyLoan["role"], MyLoan["state"], LoanTransitionAction[]]>([
    ["lender", "APPROVED", ["confirmPickup"]],
    ["lender", "PICKED_UP", ["confirmReturn"]],
    ["lender", "RETURNED", []],
    ["lender", "CANCELLED", []],
    ["borrower", "APPROVED", ["cancel"]],
    ["borrower", "PICKED_UP", []],
    ["borrower", "RETURNED", []],
    ["borrower", "CANCELLED", []],
  ])("offers the %s of a %s loan exactly %j", async (role, state, expected) => {
    listMyLoansMock.mockResolvedValue([loan({ role, state })]);

    const [item = ""] = listItems(await render());

    expect(actionsIn(item)).toEqual(expected);
  });

  it("points each control at its own loan", async () => {
    listMyLoansMock.mockResolvedValue([loan({ id: "loan-a" }), loan({ id: "loan-b", state: "PICKED_UP" })]);

    const [first = "", second = ""] = listItems(await render());

    expect(first).toContain('data-loan-id="loan-a"');
    expect(second).toContain('data-loan-id="loan-b"');
  });
});

// ---------- US-7 (#20): ratings ----------

function rateFormsIn(html: string): string[] {
  return [...html.matchAll(/data-rate-loan="([^"]+)"/g)].map((match) => match[1] ?? "");
}

describe("MyLoansContent rating (US-7 AC1)", () => {
  it.each<MyLoan["role"]>(["lender", "borrower"])(
    "offers the %s a rating form on a returned loan they haven't rated",
    async (role) => {
      listMyLoansMock.mockResolvedValue([loan({ id: "loan-r", role, state: "RETURNED", myRating: null })]);

      const [item = ""] = listItems(await render());

      expect(rateFormsIn(item)).toEqual(["loan-r"]);
    },
  );

  it.each<MyLoan["state"]>(["APPROVED", "PICKED_UP", "CANCELLED"])("offers no rating form on a %s loan", async (state) => {
    listMyLoansMock.mockResolvedValue([loan({ state, myRating: null })]);

    const [item = ""] = listItems(await render());

    expect(rateFormsIn(item)).toEqual([]);
  });

  it("shows the user's own rating instead of the form once they've rated", async () => {
    listMyLoansMock.mockResolvedValue([loan({ state: "RETURNED", otherPartyName: "Bob", myRating: 4 })]);

    const [item = ""] = listItems(await render());

    expect(rateFormsIn(item)).toEqual([]);
    expect(text(item)).toContain("You rated Bob 4/5");
  });
});

describe("MyLoansContent trust score (US-7 AC2)", () => {
  it("reads trust scores once, as the session user, in the authorized community, for the other participants", async () => {
    listMyLoansMock.mockResolvedValue([
      loan({ id: "loan-a", otherPartyId: "clx0bob000000001" }),
      loan({ id: "loan-b", otherPartyId: "clx0cara00000001" }),
      loan({ id: "loan-c", otherPartyId: "clx0bob000000001" }),
    ]);

    await render();

    expect(getTrustScoresMock).toHaveBeenCalledTimes(1);
    const [viewer, communityId, userIds] = getTrustScoresMock.mock.calls[0] ?? [];
    expect(viewer).toEqual({ id: SESSION_USER.id });
    expect(communityId).toBe(AUTHORIZED_COMMUNITY_ID);
    expect([...(userIds ?? [])].sort()).toEqual(["clx0bob000000001", "clx0cara00000001"]);
  });

  it("shows the other participant's average and rating count once they have at least 3", async () => {
    listMyLoansMock.mockResolvedValue([loan({ otherPartyId: "clx0bob000000001" })]);
    getTrustScoresMock.mockResolvedValue(new Map([["clx0bob000000001", { kind: "score", average: 4.3, count: 5 }]]));

    const [item = ""] = listItems(await render());

    expect(text(item)).toContain("4.3");
    expect(text(item)).toContain("5 ratings");
    expect(text(item)).not.toContain("Not enough ratings yet");
  });

  it.each([0, 2])("shows 'Not enough ratings yet' with %i rating(s)", async (count) => {
    listMyLoansMock.mockResolvedValue([loan({ otherPartyId: "clx0bob000000001" })]);
    getTrustScoresMock.mockResolvedValue(new Map([["clx0bob000000001", { kind: "not_enough", count }]]));

    const [item = ""] = listItems(await render());

    expect(text(item)).toContain("Not enough ratings yet");
  });

  it("shows 'Not enough ratings yet' when no score came back for the participant", async () => {
    listMyLoansMock.mockResolvedValue([loan({ otherPartyId: "clx0bob000000001" })]);

    const [item = ""] = listItems(await render());

    expect(text(item)).toContain("Not enough ratings yet");
  });

  it("never renders the other participant's ID", async () => {
    listMyLoansMock.mockResolvedValue([loan({ otherPartyId: "clx0bob000000001" })]);

    expect(await render()).not.toContain("clx0bob000000001");
  });

  it("reads no trust scores when there are no loans", async () => {
    await render();

    expect(getTrustScoresMock).not.toHaveBeenCalled();
  });
});

describe("MyLoansContent chat entry (US-9 AC1, AC6)", () => {
  beforeEach(() => {
    getCommunityAccessMock.mockResolvedValue({ user: SESSION_USER, access: ALLOW });
    getTrustScoresMock.mockResolvedValue(new Map());
  });

  it("links each loan to its request's chat thread, in the authorized community", async () => {
    listMyLoansMock.mockResolvedValue([loan()]);

    const html = await render();

    expect(html).toContain(`href="/c/${AUTHORIZED_COMMUNITY_ID}/requests/clx0request00001/chat"`);
  });

  it("shows the unread count the data layer returns for the loan's request, for this user", async () => {
    listMyLoansMock.mockResolvedValue([loan()]);
    getUnreadCountsMock.mockResolvedValue(new Map([["clx0request00001", 3]]));

    const html = await render();

    expect(html).toContain("3 unread");
    expect(getUnreadCountsMock).toHaveBeenCalledWith({ id: SESSION_USER.id }, AUTHORIZED_COMMUNITY_ID, ["clx0request00001"]);
  });

  it("shows no unread badge when nothing is unread", async () => {
    listMyLoansMock.mockResolvedValue([loan()]);

    expect(await render()).not.toContain("unread");
  });
});
