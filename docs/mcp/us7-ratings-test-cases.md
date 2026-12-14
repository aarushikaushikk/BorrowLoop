# Playwright MCP test cases: US-7 ratings (#20)

Manual-in-the-loop browser checks of US-7 against the **local dev server**. They're run by Claude Code through the Playwright MCP server, with the two Google sign-ins done by a human. These cases add to the automated suites and don't replace them:

- `src/server/domain/trust-score.test.ts`, `src/lib/validation/rating.test.ts`, `src/app/(app)/c/[communityId]/loans/rate-action.test.ts`, `my-loans.test.ts` (unit)
- `prisma/ratings.test.ts` (database: duplicates, concurrency, access control, per-community scores)

Setup, sign-in, and safety rules are in [`playwright-mcp.md`](./playwright-mcp.md). Record a run in the same format as [`demo-us2-run.md`](./demo-us2-run.md).

## What's being checked

| Criterion | Source |
| --- | --- |
| AC1: ratings only once per loan, only after Returned, only by the two people involved | Issue #20 |
| AC2: the trust score is the average of a user's ratings, shown once they have at least 3 | Issue #20 |
| Decided for #20: both ways, 1–5, score only, final, per community, shown on "My loans" | `docs/PRD.md` US-7 |

## Prerequisites

- `npm run dev` serving http://localhost:3000, with your local Postgres. **Never a shared or production deployment.**
- **Two Google accounts**, because sign-in is Google-only with no test bypass (D14):
  - **L (lender):** an **ADMIN** of community **C**, so it can approve its own listing (US-2 AC8).
  - **B (borrower):** a different account. It joins C through `/communities` → "Join community" in step S3.
- The browser profile keeps one session at a time. To switch accounts, use **Sign out** on `/communities`, then the human signs in with the other account.
- Pick future, non-overlapping dates. The examples below use January 2027. If they're already booked in your database, use others.
- Optional for X1: a third Google account **N**, a member of C that takes no part in the loans.

Replace `<C>` below with the community's ID from its URL. Use **MCP US-7 drill** as the listing title, so the run's data is easy to find later.

## Setup steps (create the data through the app)

| # | Account | Steps | Expected |
| --- | --- | --- | --- |
| S1 | — | Signed out, open `/c/<C>/loans` | Redirect to `/sign-in?callbackUrl=…%2Floans` (US-1 AC2) |
| S2 | L | Human signs in as L. Go to `/c/<C>/items/new`, upload a throwaway PNG from `.playwright-mcp/fixtures/`, fill in **MCP US-7 drill**, save. Open `/c/<C>/admin` and **Approve** it | The listing is live on `/c/<C>` |
| S3 | B | Sign out. Human signs in as B. On `/communities`, **Join community** C | C shows in B's list as a member |
| S4 | B | Open the drill's item page and **Request to borrow** three times: Loan 1 = Jan 4–5 2027, Loan 2 = Jan 7–8, Loan 3 = Jan 10–11 | "Request sent. The lender will review it." each time |
| S5 | L | Sign out, sign in as L. On the item page, **Approve** all three requests | Three loans on `/c/<C>/loans`, all "Approved" |

## Test cases

Do every check with `browser_snapshot`, which reads the accessibility tree, and take a screenshot at each **(shot)**. "Card" means that loan's entry on `/c/<C>/loans`.

### Only after Returned (AC1)

| ID | Account | Steps | Expected |
| --- | --- | --- | --- |
| R1 | L | On `/c/<C>/loans`, look at Loan 1 while it's **Approved** | No rating group and no "Submit rating" button. "Confirm pickup" is offered |
| R2 | L | **Confirm pickup** on Loan 1 | The card shows "Picked up", still with no rating form |
| R3 | L | **Confirm return** on Loan 1 **(shot)** | The card shows "Returned" and a group named "Rate B for MCP US-7 drill (1 = poor, 5 = great)", with radios 1–5 and "Submit rating". Loans 2 and 3 (Approved) have no form |

### The rating form (AC1, accessibility)

| ID | Account | Steps | Expected |
| --- | --- | --- | --- |
| F1 | L | Snapshot Loan 1's form | It's a `group` named by its legend, with five `radio`s labelled 1–5 and a `button` "Submit rating" |
| F2 | L | Click **Submit rating** without choosing a score | The browser's required-field check blocks it. `browser_network_requests` shows no new POST, and the card still has the form |
| F3 | L | Press Tab until the radio group has focus, then use the arrow keys to choose 3 | You can choose a score with the keyboard only |

### Each participant rates the other once (AC1)

| ID | Account | Steps | Expected |
| --- | --- | --- | --- |
| P1 | L | On Loan 1 choose **5**, click **Submit rating** **(shot)** | The form disappears and "You rated B 5/5" shows. It's still there after a reload |
| P2 | B | Sign out, sign in as B. Open `/c/<C>/loans` | Loan 1 is "Returned" and still offers B the form ("Rate L for MCP US-7 drill"). Rating is per participant. **B doesn't see L's 5**: there's no "5/5" anywhere on B's card |
| P3 | B | Choose **4**, submit | "You rated L 4/5". The form is gone |
| P4 | B | After T1 (Loan 2 is returned), open `/c/<C>/loans` in two tabs (`browser_tabs`), so both show Loan 2's form. Submit **4** in tab 1, then **2** in tab 2 without reloading it | Tab 1: "You rated L 4/5". Tab 2: the alert "You've already rated this loan." After a reload both tabs show 4/5, so the first rating stands |
| P5 | B | Double-click **Submit rating** quickly on a fresh form (Loan 3, after T1) with **4** | Exactly one rating is saved: the card shows "You rated L 4/5", and there's no error about a duplicate |

### Trust score (AC2)

The score is the average of the ratings that person received **in this community**, and shows only once there are 3 or more.

| ID | Account | Steps | Expected |
| --- | --- | --- | --- |
| T1 | L | Before P4 and P5: Confirm pickup and then Confirm return on Loans 2 and 3 | Both are "Returned" |
| T2 | B | After P3, before P4 (L has 1 rating from B) | Every card shows "Trust score: Not enough ratings yet" for L |
| T3 | B | After P4 (L has 2 ratings) | Still "Not enough ratings yet" |
| T4 | B | After P5 (L has 3 ratings: 4, 4, 4) **(shot)** | Every card with L shows "Trust score: ★ 4.0 (3 ratings)" |
| T5 | L | Open `/c/<C>/loans` as L (B has 1 rating, from P1) | Each card shows "Trust score: Not enough ratings yet" for B. **L's own score never shows on L's page**, only the other person's |

To check the average, not just the count: give L a different spread from B (for example 3, 4, 5 → **4.0**, or 4, 4, 5 → **4.3**) by choosing those scores in P3, P4 and P5.

### Server-side trust (AC1, security)

Run these on the local dev server only. They change the browser's own copy of the form before submitting, to show the server decides, not the page.

| ID | Account | Steps | Expected |
| --- | --- | --- | --- |
| X1 | N (optional) | Sign in as N, a member of C who takes no part in these loans. Open `/c/<C>/loans` | "You have no loans in this community yet." None of L and B's loans or scores show |
| X2 | L | On a returned loan L hasn't rated yet, use `browser_evaluate` to set the checked radio's `value` to `9`, then submit | Alert: "We couldn't save your rating. Refresh the page and try again." After a reload the form is still there, so nothing was saved |
| X3 | L | On the same form, use `browser_evaluate` to set the hidden `loanId` to the ID of a loan between two other people, or to `nonexistent0001`, then submit a valid score | The same generic error. Nothing changes on L's cards |
| X4 | L | Use `browser_evaluate` to add a hidden field `rateeId` with a made-up value, then submit **3** | The same generic error. The extra field is rejected, not ignored |

### Plain text and hygiene

| ID | Account | Steps | Expected |
| --- | --- | --- | --- |
| H1 | any | Snapshot and the page's HTML (`browser_evaluate` → `document.body.innerHTML`) on `/c/<C>/loans` | No email address and no user IDs anywhere. The other person shows by name only |
| H2 | any | `browser_console_messages` after the run | No errors from the app (Google's own sign-in page may log its own) |
| H3 | any | `browser_network_requests` during the P cases | Rating submissions are POSTs to `localhost:3000` only |

## Prompt to give Claude

> Using the Playwright MCP server against http://localhost:3000 only, run the US-7 test cases in docs/mcp/us7-ratings-test-cases.md for community `<C>`. Do the setup steps S1–S5, then R, F, P, T, X and H in this order: R1–R3, F1–F3, P1–P3, T2, T1, P4, T3, P5, T4, T5, X2–X4, H1–H3 (X1 only if I give you a third account). Stop and wait whenever an account switch needs me to sign in with Google. Use only the app's UI to create data, and never change the database. Snapshot each check, screenshot where marked, and report pass or fail per case based only on what you saw. Then write the run up as docs/mcp/demo-us7-run.md in the same format as demo-us2-run.md.

## Not covered here (covered by automated tests)

| What | Where |
| --- | --- |
| Two ratings submitted at the same moment store one row | `prisma/ratings.test.ts` "stores only one of two concurrent ratings" |
| Cancelled, picked-up and legacy OVERDUE loans can't be rated | `prisma/ratings.test.ts` "only after return" |
| A participant who left the community can't rate | `prisma/ratings.test.ts` access control |
| Ratings from another community don't count toward this one's score | `prisma/ratings.test.ts` "counts only ratings from loans in this community" |
| Rounding to one decimal | `src/server/domain/trust-score.test.ts` |

The browser can't easily check per-community scores: L and B would need returned loans in two shared communities. Add that as an extra case only if both accounts already share a second community.

## Data a run leaves behind

- The listing **MCP US-7 drill** (published) and its photo in the Cloudinary dev account
- Three returned loans between L and B, and the ratings from the run

**Ratings can't be edited or deleted through the app** (they're final by design). Remove them from your local database by hand if you need a clean state. Claude doesn't delete anything.
