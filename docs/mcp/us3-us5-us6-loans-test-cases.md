# Playwright MCP test cases: availability, loan requests, loan lifecycle, admin 403, review notifications

Browser checks for the features that had no Playwright MCP test cases yet:

| Feature | Issue | Sections |
| --- | --- | --- |
| US-1 AC4: non-admins get 403 on admin pages | US-1 | A |
| #57 listing review notifications, #58 the item page for listings that aren't live | #57, #58 | N |
| US-3 availability (blocked dates) | US-3 | V |
| US-5 loan requests | #11 | R |
| US-6 loan lifecycle, overdue, due-tomorrow reminders | #12 | C, O |
| Server-side trust and hygiene for the above | — | X, H |

Claude Code runs them through the project's Playwright MCP server (`.mcp.json`) against the **local dev server only**, and a human does the Google sign-ins. They add to the Vitest suites and don't replace them. Setup, sign-in and the safety rules are in [`playwright-mcp.md`](./playwright-mcp.md). Record a run in the same format as [`demo-us2-run.md`](./demo-us2-run.md).

## Prerequisites

- `npm run dev` serving http://localhost:3000, with your local Postgres. **Never a shared or production deployment.**
- **Two Google accounts**, because sign-in is Google-only with no test bypass (D14):
  - **L:** an **ADMIN** of community **C**.
  - **B:** a different account that is **not** an admin of C. It joins C through `/communities` → "Join community" in S3 if it isn't a member yet.
- **Use "Fenway Neighbors" from `npm run db:seed` as C.** X2 needs a live listing in C that L doesn't own, and the seed's items belong to Alice and Bob.
- The browser profile keeps one session at a time. To switch accounts, use **Sign out** on `/communities`, then the human signs in with the other account.
- Two throwaway PNGs under 5 MB in `.playwright-mcp/fixtures/`.
- The dates below use **February 2027**, so they don't collide with the US-7 run (January 2027). If any are already booked or blocked on your tent listing, shift every date in this file by the same number of days.

Replace `<C>` with the community's ID from its URL. `<tent>` and `<lamp>` are the item IDs of the two listings created in setup (from the item page URL).

Dates show on the page as `Feb 13 – Feb 14, 2027` (a range) or `Feb 24, 2027` (one day).

## Setup (create the data through the app)

| # | Account | Steps | Expected |
| --- | --- | --- | --- |
| S1 | L | Human signs in as L. Go to `/c/<C>/items/new`, upload a PNG, title **MCP US-5 tent**, any category and condition, save. Open `/c/<C>/admin` and **Approve** it. Open it from `/c/<C>/my-listings` and note `<tent>` | Live on `/c/<C>` |
| S2 | L | Sign out | Back on `/sign-in` |
| S3 | B | Human signs in as B. If C isn't in B's list on `/communities`, click **Join community** for it | C shows in B's list as a member, not "Admin" |

## Test cases

Do every check with `browser_snapshot` (the accessibility tree) and take a screenshot at each **(shot)**.

### A. Admin pages for non-admins (US-1 AC4)

| ID | Account | Steps | Expected |
| --- | --- | --- | --- |
| A1 | B | Open `/c/<C>/admin` **(shot)** | `browser_network_requests` shows the document request answered **403**. The page shows "403", "Access denied", "Only community admins can open this page." and "Back to your communities". No community name, listing or queue appears |
| A2 | B | Open `/c/not-a-community/admin` | **404**, "Page not found". The page doesn't say whether the community exists |

### N. Listing review notifications and the item page (#57, #58)

B is the lender here and L the admin, so the notices go to someone other than the person acting.

| ID | Account | Steps | Expected |
| --- | --- | --- | --- |
| N1 | B | Go to `/c/<C>/items/new`, upload the second PNG, title **MCP #58 lamp**, save | "Your listing is awaiting review" |
| N2 | B | On `/c/<C>/my-listings`, click **MCP #58 lamp** and note `<lamp>` **(shot)** | The item page opens with a status banner: "Awaiting review. Only you can see this listing until a community admin approves it. Dates you block now apply once it's live." The photo, "Unavailable dates" ("No blocked dates.") and the "Block dates" form show. There's **no** "Request to borrow" and no "Pending requests" section |
| N3 | B | In "Block dates", set Feb 20 2027 to Feb 21 2027, submit. Then click **Remove** on that range | First "Dates blocked." and the range `Feb 20 – Feb 21, 2027`. After Remove, "No blocked dates." again |
| N4 | B | Open `/notifications` | No notice that B submitted **MCP #58 lamp** (the lender is never told about their own submission) |
| N5 | — | Sign out. Human signs in as L | — |
| N6 | L | Open `/communities` | The nav shows "Notifications (n)" with n ≥ 1 |
| N7 | L | Open `/notifications` **(shot)** | A card with a "New" badge: "<B's name> submitted **MCP #58 lamp** for review in <C name>.", with the link "Open the review queue". No email address anywhere |
| N8 | L | Reload `/notifications`, then open `/communities` | The "New" badge is gone from that card, and the nav count dropped (or reads "Notifications" with no count) |
| N9 | L | Open `/c/<C>/items/<lamp>` | Not found ("This page could not be found."). An admin who doesn't own the listing can't open it on the item page until it's live |
| N10 | L | On `/c/<C>/admin`, for **MCP #58 lamp**: Reason **Other**, note `<i>MCP</i> test note`, click **Reject** | The lamp leaves the queue |
| N11 | L | Open `/notifications` | The N7 card now also says "Already reviewed" |
| N12 | — | Sign out. Human signs in as B | — |
| N13 | B | Open `/notifications` | "Your listing **MCP #58 lamp** in <C name> was not approved.", "Reason: Other", the note shown literally as `<i>MCP</i> test note` (nothing in italics), and "View My listings" |
| N14 | B | Open `/c/<C>/items/<lamp>` **(shot)** | A read-only "Not approved" section: "A community admin didn't approve this listing, so other members can't see it.", "Reason: Other" and the note as plain text. No "Unavailable dates", no "Block dates" form, no banner |
| N15 | B | Open `/c/<C>/my-listings` | **MCP #58 lamp** is labelled "Not approved" with the reason and note |

### V. Blocked dates (US-3)

| ID | Account | Steps | Expected |
| --- | --- | --- | --- |
| V1 | — | Sign out. Human signs in as L | — |
| V2 | L | Open `/c/<C>/items/<tent>` | Owner view: "Unavailable dates" ("No blocked dates."), "Pending requests" ("No pending requests.") and the "Block dates" form. **No "Request to borrow" form**, because owners can't borrow their own items |
| V3 | L | Block Start Feb 10 2027, End Feb 8 2027 | "Please fix the highlighted fields." and, under End date, "The end date must be on or after the start date." Nothing is added |
| V4 | L | With `browser_evaluate`, remove the `min` attribute from the Start date input, set Start 2020-01-01 and End 2020-01-02, submit | "Please fix the highlighted fields." and, under Start date, "The start date can't be in the past." Nothing is added. The server checks it, not only the date picker |
| V5 | L | Block Feb 10 2027 to Feb 12 2027 with the note `Away - MCP` **(shot)** | "Dates blocked." The list shows `Feb 10 – Feb 12, 2027`, "Private note: Away - MCP", and a Remove button |
| V6 | L | Block Feb 26 2027 to Feb 26 2027, then **Remove** it | It shows as `Feb 26, 2027` (a one-day block is allowed), then disappears. The Feb 10–12 block stays |
| V7 | — | Sign out. Human signs in as B | — |
| V8 | B | Open `/c/<C>/items/<tent>` **(shot)** | "Unavailable dates" lists `Feb 10 – Feb 12, 2027` with **no** private note and no Remove button. There's no "Block dates" form. "Request to borrow" and "Your requests" ("You haven't requested this item yet.") show |
| V9 | B | Request Feb 12 2027 to Feb 13 2027 | The alert "Those dates aren't available. Choose different dates." (ranges include both ends, so Feb 12 overlaps) |
| V10 | B | Request Feb 9 2027 to Feb 10 2027 | The same alert |
| V11 | B | Request Start Feb 16 2027, End Feb 15 2027 | "Please fix the highlighted fields." and "The end date must be on or after the start date." |

### R. Loan requests (US-5)

| ID | Account | Steps | Expected |
| --- | --- | --- | --- |
| R1 | B | Request Feb 13 2027 to Feb 14 2027 | "Request sent. The lender will review it." "Your requests" shows `Feb 13 – Feb 14, 2027` "Pending". The day right after a block is allowed |
| R2 | B | Request Feb 14 2027 to Feb 15 2027 | "Request sent." Overlapping **pending** requests are allowed. Two "Pending" rows |
| R3 | B | Request Feb 20 2027 to Feb 21 2027, then Feb 24 2027 to Feb 24 2027 | "Request sent." each time. Four "Pending" rows |
| R4 | B | Open `/c/<C>/loans` | A "Pending requests" section lists the four requests for **MCP US-5 tent**, each with a "Requested" badge and a "Cancel request" button. "My loans" says "You have no loans in this community yet." unless B already has loans in C |
| R5 | — | Sign out. Human signs in as L | — |
| R6 | L | Open `/c/<C>/items/<tent>` **(shot)** | "Pending requests" lists the four ranges, each with B's name (no email) and **Approve** / **Decline** |
| R7 | L | **Approve** `Feb 13 – Feb 14, 2027` | It leaves the pending list. "Unavailable dates" gains a "Booked" list with `Feb 13 – Feb 14, 2027` |
| R8 | L | **Approve** `Feb 14 – Feb 15, 2027` **(shot)** | The alert "Those dates are no longer available, so this request can't be approved." It stays pending. Nothing else changes |
| R9 | L | **Decline** `Feb 14 – Feb 15, 2027` and `Feb 20 – Feb 21, 2027` | Both leave the pending list. "Booked" still lists only Feb 13–14: declining reserves nothing |
| R10 | L | Open `/c/<C>/loans` | One card: **MCP US-5 tent**, "Approved", "Lending to <B's name> · Feb 13 – Feb 14, 2027", a trust score line, and only **Confirm pickup**. No "Cancel loan" for the lender |
| R11 | — | Sign out. Human signs in as B | — |
| R12 | B | Open `/c/<C>/items/<tent>` | "Your requests": Feb 13–14 "Approved", Feb 14–15 "Declined", Feb 20–21 "Declined", Feb 24 "Pending". "Booked" shows Feb 13–14 |
| R13 | B | Open `/notifications` **(shot)** | Two notices: "Your request to borrow **MCP US-5 tent** in <C name> for Feb 14 – Feb 15, 2027 was declined." and the same for Feb 20 – Feb 21, 2027, each with "View the item" |
| R14 | B | Request Feb 20 2027 to Feb 21 2027 again | "Request sent." Declined dates stayed available |

### C. Loan lifecycle (US-6)

| ID | Account | Steps | Expected |
| --- | --- | --- | --- |
| C1 | B | On `/c/<C>/loans`, click **Cancel request** for `Feb 24, 2027` | It disappears from "Pending requests". The item page lists it as "Cancelled" |
| C2 | B | Look at the Feb 13–14 card on `/c/<C>/loans` | "Approved", "Borrowing from <L's name>", and only **Cancel loan**. No "Confirm pickup" for the borrower |
| C3 | — | Sign out. Human signs in as L | — |
| C4 | L | On the tent page, **Approve** `Feb 20 – Feb 21, 2027` (from R14) | "Booked" lists Feb 13–14 and Feb 20–21 |
| C5 | L | On `/c/<C>/loans`, **Confirm pickup** on the Feb 13–14 loan | The card shows "Picked up", and only **Confirm return** is offered |
| C6 | — | Sign out. Human signs in as B | — |
| C7 | B | Open `/c/<C>/loans` | The Feb 13–14 card is "Picked up" with **no** buttons (only the lender confirms return). The Feb 20–21 card is "Approved" with **Cancel loan** |
| C8 | B | Click **Cancel loan** on the Feb 20–21 card **(shot)** | The card shows "Cancelled" with no buttons. On the tent page, "Booked" no longer lists Feb 20–21: cancelling frees the dates |
| C9 | — | Sign out. Human signs in as L | — |
| C10 | L | **Confirm return** on the Feb 13–14 loan | "Returned", no lifecycle buttons. The US-7 rating form appears (don't rate in this run). The Cancelled card has no buttons either |
| C11 | L | Open `/c/<C>/items/<tent>` | "Booked" is gone (returned and cancelled loans reserve nothing). The Feb 10–12 block is still listed |

### O. Overdue and due-tomorrow reminders (US-6, optional, two days)

The date pickers don't accept past dates, so an overdue loan can only be made by waiting a day. Run this only if you can come back the next day.

| ID | Account | Steps | Expected |
| --- | --- | --- | --- |
| O1 | B, then L | Day 1: B requests the tent for **today to today**. L approves it and clicks **Confirm pickup** | The card shows "Picked up" and no "Overdue" badge |
| O2 | L, then B | Day 2: open `/c/<C>/loans` as each account **(shot)** | The card shows "Picked up" **and** a red "Overdue" badge for both the lender and the borrower |
| O3 | L | Click **Confirm return** | "Returned", and the "Overdue" badge is gone |
| O4 | any | `browser_navigate` to `/api/cron/loan-reminders` | HTTP **401** and the JSON `{"error":"Unauthorized"}`. Nothing is sent without the cron secret |
| O5 | human, then B | Day 1: B requests the tent for **tomorrow to tomorrow**, L approves it and confirms pickup. **The human** runs the reminder job with the cron secret from their own environment (Claude never reads `.env*`). Then B opens `/notifications` | "Your loan of **MCP US-5 tent** in <C name> is due back tomorrow, <tomorrow's date>." with "View My loans". Afterwards L confirms the return |

### X. Server-side trust

These change the browser's copy of a form before submitting it, to show that the server decides, not the page. L is still signed in after C11, so run X2 first, then switch to B for X1 and X3.

| ID | Account | Steps | Expected |
| --- | --- | --- | --- |
| X1 | B | On the tent page's request form, use `browser_evaluate` to set the hidden `itemId` to `nonexistent0001`, then request Mar 1–2 2027 | The alert "We couldn't send that request. Refresh the page and try again." Nothing is added to "Your requests" |
| X2 | L | Open a seeded item L doesn't own (for example Alice's **Stand mixer**). Use `browser_evaluate` to set the request form's hidden `itemId` to `<tent>`, then request Mar 1–2 2027 | The alert "You can't borrow your own item." The tent's pending list doesn't change |
| X3 | B | Open `/c/<C>/items/<tent>`. Use `browser_evaluate` → `document.body.innerHTML` and search it for `Away - MCP` | Not found: the lender's private note never reaches other members |

### H. Hygiene

| ID | Account | Steps | Expected |
| --- | --- | --- | --- |
| H1 | any | On `/c/<C>/loans`, the tent page and `/notifications`, read `document.body.innerHTML` | No email addresses. People show by name only |
| H2 | any | `browser_console_messages` after the run | No errors from the app. Google's sign-in page may log its own, and A1/A2/N9 log their expected 403/404 |
| H3 | any | `browser_network_requests` during the R and C cases | Every form submission is a POST to `localhost:3000` only |

## Prompt to give Claude

> Using the Playwright MCP server against http://localhost:3000 only, run the test cases in docs/mcp/us3-us5-us6-loans-test-cases.md for community `<C>`. Do S1–S3, then A, N, V, R, C, X and H in the order written. Run O only if I say I'll come back the next day, and stop at O5 for me to run the reminder job. Stop and wait whenever an account switch needs me to sign in with Google. Use only the app's UI to create data, and never change the database or read `.env*` files. Snapshot each check, screenshot where marked, and report pass or fail per case based only on what you saw. Then write the run up as docs/mcp/demo-loans-run.md in the same format as demo-us2-run.md.

## Not covered here (covered by automated tests)

| What | Where |
| --- | --- |
| Two overlapping requests approved at the same moment: only one wins | `prisma/loan-requests.test.ts` |
| A member of another community can't see, request or block dates on C's items | `src/proxy.test.ts`, `prisma/availability.test.ts`, `prisma/loan-requests.test.ts` |
| A suspended or removed member loses access straight away | `prisma/membership.test.ts`, `prisma/admin-access.test.ts` |
| Every disallowed transition, and a wrong actor (a borrower confirming pickup or return, a lender cancelling). The browser can't fake these: a borrower's page never renders the lender's forms, and Server Action IDs can't be typed in | `src/server/domain/loan-lifecycle.test.ts`, `prisma/loans.test.ts` |
| Overdue and due-tomorrow rules around midnight UTC | `src/server/domain/loan-due-dates.test.ts` (fake timers) |
| The reminder job sends once per loan and only for picked-up loans due tomorrow | `prisma/loan-reminders.test.ts` |
| Notification reads are scoped to the user and to communities they still belong to | `prisma/notifications.test.ts` |
| Admins of other communities aren't notified of submissions | `prisma/notifications.test.ts` |

## Data a run leaves behind

- **MCP US-5 tent** (published) with the Feb 10–12, 2027 block, one returned loan, one cancelled loan, two declined and one cancelled request, plus its photo in the Cloudinary dev account.
- **MCP #58 lamp** (rejected, archived) and its photo.
- The notifications from N, R and O.
- If O ran: one more returned loan.

Claude doesn't delete anything. Archive or remove these by hand if you want a clean state.
