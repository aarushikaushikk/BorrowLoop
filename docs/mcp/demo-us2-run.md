# Playwright MCP demo run: US-2 listing review, end to end

- **Date:** 2026-12-06
- **Server:** `playwright` from `.mcp.json` (`@playwright/mcp@0.0.86`, Chrome, headed, persistent profile)
- **Target:** local dev server, `npm run dev` at http://localhost:3000. Not production.
- **Account:** one Google account that is an ADMIN of "Fenway Neighbors". Self-review is allowed (US-2 AC8).
- **Driven by:** Claude Code, through Playwright MCP tools only. The one manual step was the Google sign-in.
- **Test files:** a 240×240 generated PNG (`test-drill.png`, 119 KB) and a text file named `not-an-image.png`. Both were kept in the gitignored `.playwright-mcp/fixtures/` folder.

Setup and how to reproduce: [`playwright-mcp.md`](./playwright-mcp.md).

## Results

| # | Check | Criterion | Result | What the browser showed |
| --- | --- | --- | --- | --- |
| A1 | Signed-out `/communities` redirects to sign-in | US-1 AC2 | **Pass** | Landed on `/sign-in?callbackUrl=%2Fcommunities` |
| A2 | Signed-out `/c/some-community/admin` redirects to sign-in | US-1 AC2 | **Pass** | Landed on `/sign-in?callbackUrl=%2Fc%2Fsome-community%2Fadmin` |
| A3 | Sign-in offers only Google | US-1 AC1 | **Pass** | The only control is a "Continue with Google" button |
| B | Manual Google sign-in | — | Done | Landed on `/communities` showing "Fenway Neighbors · Admin" |
| B+ | Nonexistent community, signed in | US-1 AC3 | **Pass** | After sign-in, the leftover callback to `/c/some-community/admin` got a **404** (console log) |
| C1 | Text file disguised as `.png` is rejected | US-2 AC2 | **Pass** | Alert: "Please upload a JPEG or PNG photo." No details form appeared |
| C2 | Valid PNG gives an empty details form | US-2 AC1 | **Pass** | Empty Title, Description, Category, and Condition fields. The photo was later served from `res.cloudinary.com` |
| C3 | Saving holds the listing for review | US-2 AC3 | **Pass** | "Your listing is awaiting review … usually … within 24 hours. Other members can't see it until it's approved." |
| C4 | Hidden from the community before approval | US-2 AC3 | **Pass** | `/c/<id>` listed the 4 seeded items only |
| C5 | My listings shows it as pending | US-2 AC9 | **Pass** | "Awaiting review · Submitted less than an hour ago" |
| D1 | Admin queue: oldest first, with full details | US-2 AC4 | **Pass** | "2 waiting · 0 over 24h". The older "shoes" listing came first. Each entry had a photo (with alt text), category and condition, "Listed by …", time waiting, and description |
| D2 | Self-review is allowed and visible | US-2 AC8 | **Pass** | A "Your listing" badge appeared on the listing, and Approve worked |
| D3 | Approve | US-2 AC6 | **Pass** | Queue dropped to "1 waiting". "shoes" was left untouched |
| E1 | Live for members after approval | US-2 AC6 | **Pass** | "MCP demo: cordless drill" was first on `/c/<id>` |
| E2 | My listings shows it as live | US-2 AC9 | **Pass** | Labelled "Live", and the title now links to the item page |

**15 checks, 15 passed. No failures.**

Not checked here: AC5 (the 24-hour marker), AC7 (reject), and the access-denied part of AC8. They need a 24-hour-old listing, a second account, or a decision you can't undo, and the database test suites already cover them. The browser also can't show whether a rejected file reached Cloudinary. `src/server/images/validate-upload.test.ts` covers that.

## Findings

1. **Performance hint (minor).** Next.js warned that the first photo in the admin queue is the page's Largest Contentful Paint, and suggested `loading="eager"` (or `priority`) for it. This is a possible small follow-up in `community-admin-content.tsx`. It isn't a bug.
2. **Slow first loads in dev.** Community pages took about 10–15 s to load the first time, while the dev server compiled each route. During that time the Suspense fallback ("Loading community…") showed, briefly went away, and came back before the real content appeared. Waiting for a fallback to disappear wasn't enough: the reliable approach was to wait for the expected content. This hasn't been checked against `npm run build && npm run start`. It's worth checking there before treating it as an app issue.
3. **Console errors:** none from the app. The 3 errors logged were 2 from Google's own sign-in page (`accounts.google.com … surveyagc` 404) and the expected 404 from B+.

## Data this run left behind

- One **published** listing, "MCP demo: cordless drill", in Fenway Neighbors, plus its photo in the Cloudinary dev account. Delete or archive it by hand if you don't want it there. Claude didn't delete anything.
- Your earlier "shoes" listing is still **awaiting review**, as before.

## Screenshots

| Stage | Screenshot |
| --- | --- |
| A: signed-out sign-in page | ![](./screenshots/a-signed-out-sign-in.png) |
| C1: disguised file rejected | ![](./screenshots/c1-rejected-fake-png.png) |
| C3: awaiting review | ![](./screenshots/c2-awaiting-review.png) |
| C5: My listings, pending | ![](./screenshots/c3-my-listings-pending.png) |
| D1: admin queue, oldest first | ![](./screenshots/d1-admin-queue.png) |
| D3: after approve | ![](./screenshots/d2-after-approve.png) |
| E1: live on the community page | ![](./screenshots/e1-community-live.png) |
| E2: My listings, live | ![](./screenshots/e2-my-listings-live.png) |

## Tool calls used

`browser_navigate`, `browser_snapshot` (the accessibility tree, used for every check), `browser_click`, `browser_file_upload`, `browser_fill_form` (text boxes and both dropdowns), `browser_wait_for`, `browser_take_screenshot`, `browser_console_messages`.
