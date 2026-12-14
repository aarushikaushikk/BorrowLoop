# US-4 plain-words search: Playwright MCP test cases (#10)

Browser test cases for US-4, run through the project's Playwright MCP server (`.mcp.json`) against the **local dev server only**. They follow the US-2 pattern in [`demo-us2-run.md`](./demo-us2-run.md). Setup, the manual Google sign-in, and the safety rules are in [`playwright-mcp.md`](./playwright-mcp.md).

These check the acceptance criteria on real pages. They add to the Vitest suites and don't replace them:

- Unit tests (`npm test`): parsing, synonyms, ranking, reasons, validation, actions, and page rendering.
- Database suites (`npm run test:db`): `prisma/search.test.ts` and `prisma/open-requests.test.ts`.

## Preconditions

1. **`main` is running.** US-4 was merged in #69, so start `npm run dev` from `main` (or a branch based on it), at http://localhost:3000.
2. **Your dev database has the US-4 migration.** Apply `20261212120000_us4_open_requests` to it (`npm run db:deploy`). Without it, posting an open request fails. Creating or running a migration needs your approval (CLAUDE.md).
3. **Seed data exists.** `npm run db:seed` creates "Fenway Neighbors" with Alice Lender (ADMIN) and Bob Borrower, and four published listings: Alice's Cordless drill, 4-person camping tent and Stand mixer, and Bob's Portable projector. The seed also blocks the drill from Dec 24 to Dec 27, 2026.
4. **Your Google account is a member of Fenway Neighbors.** Replace `<id>` below with that community's ID, which is in the URL of its page.
5. **Optional, for TC-07.** One listing of your own in Fenway Neighbors whose title contains "drill". The US-2 demo left "MCP demo: cordless drill".

"This Saturday" depends on the day the run happens. Work out the expected date before starting, and record it in the run log.

**Watch the drill's seeded block (Dec 24–27, 2026).** Search hides items that aren't free on the requested dates, so if the run's "this Saturday" falls in that range (a run from Dec 20 to Dec 26, 2026, when "this Saturday" is Dec 26), TC-04 finds no drill. That's correct behaviour, not a failure: record TC-04 as "not run (seeded block)", or run it in another week. Only Alice, the drill's owner, could remove the block, and she's a seed account nobody can sign in as.

## Test cases

| ID | Steps | Expected | Criterion |
| --- | --- | --- | --- |
| TC-01 | Signed out, open `/c/<id>/search`. | Redirected to `/sign-in?callbackUrl=%2Fc%2F<id>%2Fsearch`. "Continue with Google" is the only sign-in option. | US-1 AC2 |
| TC-02 | Manual step: sign in with Google in the Playwright window. | Lands back on `/c/<id>/search`. | — |
| TC-03 | Open `/c/<id>` and click **Search**. | Arrives at `/c/<id>/search` with the heading "Find something to borrow", a "What do you need?" box, and optional From and To date fields. | US-4 |
| TC-04 | Search `something to hang shelves this Saturday`. | The URL holds the search (`?q=…`), so it can be shared. **Cordless drill** is listed with "Tools · Good" and the reason `Title matches "drill" (for "hang shelves") · Free <this Saturday>`. | AC1, AC2 |
| TC-05 | Search `movie night`. | **Portable projector** is listed with the reason `Title matches "projector" (for "movie night")`. There are no dates, so there's no "Free …" part. | AC1, AC2 |
| TC-06 | Search `camping` with **From** and **To** set to next weekend. | **4-person camping tent** is listed. The reason ends with `Free <From> – <To>`: the form dates override the text. | AC1, AC2 |
| TC-07 | Optional: search `drill`. | Alice's **Cordless drill** is listed, but your own drill listing isn't (members can't borrow their own items). | AC1 |
| TC-08 | Click a result's title. | Opens that item's page, `/c/<id>/items/<itemId>`. | AC1 |
| TC-09 | Search `x`. | The message "Describe what you need in at least 2 characters." No results and no open-request form. | Validation |
| TC-10 | Search `drill 2020-01-01`. | The alert "That date has already passed. Search for today or a later date." No results. | AC1 (dates) |
| TC-11 | Search `a kayak this weekend`. | The heading "Nothing matched", then a "Post an open request" form with **a kayak this weekend** in the description and the coming Saturday and Sunday in From and To. | AC3 |
| TC-12 | Submit that form. | The status "Posted. Members of this community have been told what you're looking for." After the refresh, "Wanted in this community" shows `<your name> is looking for: a kayak this weekend` with the weekend dates and a **Close request** button. | AC3 |
| TC-13 | Search `zzqx`, change the description to `<b>Bold?</b> a canoe`, and post it. | The request shows the text `<b>Bold?</b> a canoe` literally. Nothing is bold, because user text is plain text. | Security (XSS) |
| TC-14 | Click **Close request** on both requests you posted. | Each one disappears from "Wanted in this community". With none left, the section says "No open requests right now." | AC3 (close) |
| TC-15 | Signed in, open `/c/not-a-community/search`. | A 404 page. Nothing about other communities is revealed. | US-1 AC3 |
| TC-16 | Throughout: read the console messages. | No errors from the app. Errors from Google's sign-in page don't count. | — |

## Not covered by a one-account run

These need a second signed-in account or test data the UI can't create. The Vitest suites cover them.

| Behaviour | Why not in the browser | Covered by |
| --- | --- | --- |
| An item blocked, or on an approved or picked-up loan, on the requested dates is hidden | Only the owner (Alice) can block dates or approve a loan | `prisma/search.test.ts` |
| Other communities' items never appear | Needs a second community with items | `prisma/search.test.ts`, `src/server/dal/search.test.ts` |
| Every other member is notified of an open request, and the requester isn't | You're the requester, so the notice goes to Alice and Bob, not to you | `prisma/open-requests.test.ts` |
| A notice shows "<name> is looking for: …" on `/notifications`, linking to search | Needs to be signed in as Alice or Bob | `src/app/(app)/notifications/notifications-open-requests.test.ts`, `prisma/open-requests.test.ts` |
| Only the requester can close a request | Needs a second account | `prisma/open-requests.test.ts` |
| Expired requests are hidden | Needs a request more than 14 days old | `prisma/open-requests.test.ts` |
| Server-side description errors (empty, over 500 characters) | The browser's `required` and `maxLength` stop the form first | `src/lib/validation/search.test.ts`, `src/app/(app)/c/[communityId]/search/actions.test.ts` |

With a second Google account that is a member of Fenway Neighbors, add: sign in as that account after TC-12, open `/notifications`, and confirm the "… is looking for: a kayak this weekend" notice with a link to the community's search page.

## Data a run leaves behind

- Two **closed** open requests by your account in Fenway Neighbors.
- `OPEN_REQUEST_POSTED` notifications for Alice and Bob (and any other members), pointing at those requests.

Claude doesn't delete anything. Remove them by hand if you don't want them.

## Prompt to give Claude

> Using the Playwright MCP server against http://localhost:3000, run the test cases in `docs/mcp/us4-test-cases.md` for community `<id>`. Stop at TC-02 while I sign in with Google. Take a screenshot at each test case, check console messages at the end, and record pass or fail per test case, based only on what you observed, in `docs/mcp/demo-us4-run.md`.
