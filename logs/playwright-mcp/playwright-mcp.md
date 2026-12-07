# BorrowLoop – Annotated Claude Code Session Log (HW5, Playwright MCP)

**Author:** Aarushi Kaushik
**Tool:** Claude Code v2.1.337 (desktop app), model Opus 5.5
**Session date:** 6 December 2026 (about 17:00–18:15 local time)
**Work covered:** Connecting a Playwright MCP server to our Claude Code setup, writing the setup docs, running a complete US-2 workflow (submit a listing, approve it as admin, check it is live) through the MCP browser tools, and writing the description for PR #60.

## How to read this log

- Transcript sections (in code blocks) were rendered from the session's JSONL file in the same style as the Claude Code export used in my earlier logs. Wording and order are unchanged. Claude's internal reasoning isn't shown.
- **Annotations** (blockquotes starting with "Annotation") are my commentary, added afterwards.
- Collapsed tool calls ("ctrl+o to expand") were collapsed in the rendering. A `⎿` line under them lists the files written or edited. "Called playwright N times" means N Playwright MCP browser actions (navigate, snapshot, click, file upload, screenshot, console messages and so on). "Did not run 1 call" means a tool call was refused by a permission rule or by the tool itself; the annotations say which.
- Lines ending in "· summary" are Claude's end-of-turn recap.
- **All Git commands were run by me, outside this session.** Our project rules block Claude from running `git add`, `commit`, `push` and similar commands. I also ran the `claude mcp add` command myself in my terminal, so it doesn't appear in the transcript.
- Edits made for submission: my home-folder path is shortened to `~`. No credentials appear in this session.

## The session at a glance

| Step | What happened | Section |
| --- | --- | --- |
| Plan | Plan mode: choose the server, scope and demo workflow | 1 |
| Docs first | Setup guide, `.gitignore`, README and CLAUDE.md pointers | 2 |
| Connect | I ran `claude mcp add`; Claude checked `claude mcp list` | 3 |
| Demo A | Signed-out redirects and the Google-only sign-in page | 4 |
| Demo B–E | My Google sign-in, then submit, approve and verify the listing | 5 |
| Results | 15 checks, findings, leftover data, files | 6 |
| PR | Description for PR #60 | 7 |

## 1. Planning the MCP task in plan mode

```text
❯ /plan

  ⎿  Turned on plan mode

❯ You are senior AI developer helping me to plan the below Task. I will use
  playwright mcp

  Connect at least one MCP server to your Claude Code workflow:

  Choose a relevant server: database MCP, Playwright (browser testing), GitHub,
  Figma, or another
  Configure with claude mcp add
  Demonstrate a complete task that uses the MCP connection
  Document the setup process and what it enables
  Requirements: Working MCP server configuration. At least one demonstrated
  workflow using the MCP server. Setup documentation (how to reproduce).

  Ran 3 shell commands, did not run 1 call (ctrl+o to expand)

⏺ Answered Claude's questions:
  ⎿  · Which BorrowLoop workflow should the Playwright MCP demo run? (The app
     signs in with Google only, so for any signed-in step you log in by hand
     once in the browser Playwright opens, and Claude takes over from there.)
     (US-2 end-to-end + access checks (Recommended) / Access-control smoke test
     only / UI/accessibility audit) → US-2 end-to-end + access checks
     (Recommended)
     · Where should the Playwright MCP server be configured? (Project
     (.mcp.json) (Recommended) / Local (just me)) → Project (.mcp.json)
     (Recommended)
     · For the US-2 flow, is your Google account already an ADMIN member of a
     community in your local dev database? Admins can review their own listings,
     so one account can do the whole flow. (Yes, already admin / No / not sure)
     → Yes, already admin

  Wrote 1 file (ctrl+o to expand)
  ⎿  ~/.claude/plans/you-are-senior-ai-groovy-lamport.md

⏺ User approved Claude's plan:
  ⎿  Plan saved (full text below)

     # Plan: Connect Playwright MCP and demo it on the US-2 listing flow

     ## Context
     The course asks for one MCP server connected to Claude Code (set up with `claude mcp add`), one complete task done through it, and setup docs someone else can follow. The repo is on branch `feature/add-playwright-mcp`. Only the `github` (HTTP) MCP server is configured today, and there's no `.mcp.json`.

     US-2 (photo listing → admin review) is built: `src/app/(app)/c/[communityId]/items/new`, `/admin`, `/my-listings`, and the community page. That makes it a good real flow for Playwright MCP to drive in a browser. The answers you gave:
     - **Demo:** US-2 end-to-end plus signed-out access checks.
     - **Scope:** project, so the config goes in a checked-in `.mcp.json`.
     - **Admin:** your Google account is already an ADMIN of a community in the local dev DB. Self-review is allowed (PRD US-2 AC8), so one account can do the whole flow.

     **Constraint:** sign-in is Google OAuth only, which can't be automated. Playwright MCP runs a **headed browser with a persistent profile**. You sign in by hand once in that window, and Claude drives everything after that. No test-only auth bypass is added.

     ## Steps

     ### 1. Configure the server (you run `claude mcp add`; Claude only reads)
     - Look up the current version with `npm view @playwright/mcp version` and pin it. An unpinned `@latest` would be an unreviewed dependency (security.md §13).
     - Run this from the repo root:
       ```
       claude mcp add playwright --scope project -- npx -y @playwright/mcp@<version> --browser chrome --output-dir .playwright-mcp
       ```
       This writes `.mcp.json` (committed). It doesn't touch `package.json`.
     - If Chrome isn't installed: `npx playwright install chrome`.
     - Restart Claude Code. Check that `claude mcp list` shows `playwright … ✔ Connected` and that `/mcp` lists its tools (`browser_navigate`, `browser_snapshot`, `browser_click`, `browser_type`, `browser_file_upload`, `browser_take_screenshot`, …). The first time, Claude Code asks you to approve the project-scoped server.
     - Add `/.playwright-mcp/` to `.gitignore` for raw screenshots, traces, and console logs. Copy only selected screenshots into the docs.
     - *(Optional)* Add `"mcp__playwright"` to `permissions.allow` in `.claude/settings.json` so each browser action doesn't prompt. Leave it out if you want to approve every step.

     ### 2. Preconditions for the demo (you)
     - Start the dev server with `npm run dev` (Postgres up, `.env` in place; Claude doesn't read either).
     - Put a small JPEG or PNG (< 5 MB, no GPS EXIF) in the scratchpad. Don't commit it.
     - Note: the dev server uploads to your real Cloudinary dev account. This is a manual demo, not a unit test, so the "mock Cloudinary" rule doesn't apply.

     ### 3. Demo workflow (Claude drives it through Playwright MCP tools)
     **A. Signed out (fresh context, before you sign in)**
     1. `browser_navigate` to `/communities` and `/c/<id>/admin` → confirm a redirect to `/sign-in?callbackUrl=…` (US-1 AC2, `src/proxy.ts`).
     2. Snapshot the sign-in page. It shows only the Google button.

     **B. Sign in (you):** click "Sign in with Google" in the Playwright window and finish OAuth. Claude waits, then confirms it lands on `/communities`.

     **C. Lender submits (US-2 AC1, AC3)**
     3. Go to `/c/<id>/items/new`, then `browser_file_upload` the test image.
     4. Fill in title, category, condition, and description, then submit. Confirm the page says "awaiting review, usually within 24 hours".
     5. Also check AC2: upload a non-image (for example a `.txt` renamed to `.png`) → a clear error appears, and no form is shown.

     **D. Admin reviews (US-2 AC4, AC6)**
     6. On `/c/<id>/admin`, confirm the new listing is in the queue with photo, details, lender name, and time waiting, oldest first.
     7. Click Approve.

     **E. Result (US-2 AC6, AC9)**
     8. On `/c/<id>`, the listing is now visible.
     9. On `/c/<id>/my-listings`, it's labelled live.
     10. Take a `browser_take_screenshot` at each lettered stage, and check `browser_console_messages` for errors.

     Whatever happens is recorded as observed. If a step fails, it's reported as a finding (with a screenshot), not worked around.

     ### 4. Documentation (Claude writes, you commit)
     - **`docs/mcp/playwright-mcp.md`** (new):
       - What Playwright MCP is and why this project uses it: driving the real app to verify acceptance criteria, which complements Vitest and the planned Playwright E2E tests.
       - Prerequisites: Node, Chrome, a running dev server.
       - The exact `claude mcp add` command, the resulting `.mcp.json`, and how to verify it (`claude mcp list`, `/mcp`).
       - The manual Google sign-in step and why it exists.
       - A reproducible demo script (the steps from §3) and the prompt to give Claude.
       - What it enables: AC verification, regression checks, accessibility snapshots, and UI debugging with console and network output.
       - Safety notes: the browser profile holds your Google session, page content is untrusted, never point it at production, and keep raw output out of git.
       - Troubleshooting: server not connecting, browser already in use, profile reset.
     - **`docs/mcp/demo-us2-run.md`** (new): the run log with date, the prompt used, the tool calls made, the result per AC (pass/fail), and embedded screenshots from `docs/mcp/screenshots/` (redact your email if it shows).
     - **`README.md`**: add a short "MCP servers" section linking to the setup doc.
     - **`CLAUDE.md`**: add one line under Commands/Project documents pointing to `docs/mcp/playwright-mcp.md`, and note that Playwright MCP is for the local dev server only.

     ## Files
     - `.mcp.json` (new, created by `claude mcp add`)
     - `.gitignore` (add `/.playwright-mcp/`)
     - `docs/mcp/playwright-mcp.md`, `docs/mcp/demo-us2-run.md`, `docs/mcp/screenshots/*.png` (new)
     - `README.md`, `CLAUDE.md` (small additions)
     - `.claude/settings.json` (optional allow rule)

     No app code, schema, migrations, or `next.config.ts` changes.

     ## Verification
     - `claude mcp list` shows playwright Connected, and `cat .mcp.json` shows the pinned version.
     - The demo in §3 runs to completion in this session, with screenshots saved and a pass/fail per AC recorded from actual observation.
     - A teammate check: following only `docs/mcp/playwright-mcp.md` from a fresh clone should reproduce the connection.
     - `npm run lint` still passes (docs only, as a sanity check).
     - You commit. Suggested message: `docs(mcp): add Playwright MCP setup and US-2 demo run`.
```

> **Annotation:** I turned on plan mode and pasted the HW5 requirement, saying up front that I wanted Playwright. Before asking anything, Claude read the repo, `src/proxy.ts`, the auth config and the seed. Its first read command was refused because it included `cat .env.example`, and it retried without that file. It then asked three questions. The useful one was whether my Google account was already an admin of a community, because US-2 allows admins to approve their own listings, so one account could run the whole flow. The plan is honest about the one thing MCP can't do here: Google OAuth can't be automated, so I sign in by hand once and Claude drives everything else. I liked that it pinned the package version instead of using `@latest`, citing our dependency rule (security.md §13), and that it said failures would be recorded as findings, not worked around.

## 2. Writing the setup docs before the server exists

```text
  Ran 2 shell commands, read 1 file, wrote 1 file, made 3 edits, did not run 1 call (ctrl+o to expand)
  ⎿  docs/mcp/playwright-mcp.md, .gitignore, CLAUDE.md, README.md

⏺ I've added the setup docs and the `.gitignore` entry. The browser demo hasn't
  started yet because the Playwright server needs you to add it and restart
  Claude Code first.

  **Changes so far:**
  - **`.gitignore`**: ignores `/.playwright-mcp/`, where Playwright saves raw
    screenshots and logs.
  - **`docs/mcp/playwright-mcp.md`** (new): the full setup guide, covering
    prerequisites, the exact command, how to check it worked, the manual Google
    sign-in step, the demo prompt, what it enables, safety rules and
    troubleshooting.
  - **`README.md` and `CLAUDE.md`**: a short note in each pointing to that
    guide.

  The latest `@playwright/mcp` is **0.0.86**, so the command pins that version.
  Chrome is installed on your Mac.

  **Your steps:**
  1. From the repo root, run:
     ```
     claude mcp add playwright --scope project -- npx -y @playwright/mcp@0.0.86 --browser chrome --output-dir .playwright-mcp
     ```
     This creates `.mcp.json`.
  2. Start the dev server with `npm run dev`.
  3. Restart Claude Code in the repo and approve the `playwright` server when
     asked. `claude mcp list` should then show it as Connected.
  4. In the new session, send me:
     - the **community ID** where you're an admin
     - the **full path** to a test JPEG or PNG under 5 MB that's outside the
       repo

  Then I'll run steps A–E: check that signed-out pages redirect, wait for your
  Google sign-in, submit a listing, approve it as admin, and confirm it's live.
  I'll take screenshots at each stage. After that I'll write
  `docs/mcp/demo-us2-run.md` with a pass or fail for each acceptance criterion,
  based only on what the browser actually shows.

  The new session won't remember this conversation. Point it at
  `~/.claude/plans/you-are-senior-ai-groovy-lamport.md`, or
  say "run the Playwright MCP demo from docs/mcp/playwright-mcp.md".

  Once everything is done, the suggested commit message is `docs(mcp): add
  Playwright MCP setup and US-2 demo run`.
```

> **Annotation:** Claude looked up the current `@playwright/mcp` version (0.0.86) and wrote the setup guide and the small README and CLAUDE.md pointers. It tried to add the `.gitignore` entry with a shell `>>` append, which the auto-mode classifier blocked, so it made the same change with the Edit tool. It left `claude mcp add` for me to run, since that changes my Claude Code configuration. Writing the guide before connecting meant a few details were guesses, like the sign-in button's label, which the demo later corrected.

## 3. Adding the server and checking the connection

```text
❯ claude mcp list

  Ran 2 shell commands (ctrl+o to expand)

⏺ The Playwright server is set up and connected, and I can use its browser tools
  in this session.

  ```
  github:     https://api.githubcopilot.com/mcp/ (HTTP) - ✔ Connected
  playwright: npx -y @playwright/mcp@0.0.86 --browser chrome --output-dir .playwright-mcp - ✔ Connected
  ```

  `.mcp.json` matches what `docs/mcp/playwright-mcp.md` says it should contain.
  That includes the pinned version 0.0.86 and the output folder, which is
  gitignored.

  Your dev server is running too. A quick request to `/communities` came back as
  a 307 redirect to `/sign-in?callbackUrl=%2Fcommunities`. That's the signed-out
  behaviour step A checks for, and I'll still confirm it in the browser.

  To start the demo, send me two things:
  1. **The ID of the community where you're an admin.** It's the part of the
     address after `/c/`.
  2. **The full path to a test JPEG or PNG**, under 5 MB and outside the repo.

  Then I'll run step A, the signed-out checks. When a Chrome window opens on the
  sign-in page, sign in with Google yourself and tell me you're done. I'll take
  over from there.
```

> **Annotation:** Between these two prompts I ran the `claude mcp add playwright --scope project …` command from section 2 in my terminal, which created `.mcp.json`, and restarted Claude Code. When I typed `claude mcp list`, Claude ran it and confirmed both the GitHub and Playwright servers were connected, and that `.mcp.json` matched the guide. It also made one `curl` request to check the dev server was up. The 307 redirect to `/sign-in` was an early sign that step A would pass.

## 4. Step A: signed-out checks

```text
❯ test in this session?

⏺ Yes, I'll run it here. I'll start with the signed-out checks, which don't need
  the community ID or an image, and make the test images myself.

  Ran 1 shell command (ctrl+o to expand)

⏺ Fixing the image generator; I made it too convoluted.

  Ran 1 shell command (ctrl+o to expand)

⏺ Test files ready. Starting step A (signed out) in the browser.

  Called playwright (ctrl+o to expand)

⏺ Redirected as expected. Now an admin path. The proxy checks for a session
  cookie before looking up the community, so any ID will do here:

  Called playwright 4 times (ctrl+o to expand)

⏺ Step A passed:
  - `/communities` → `/sign-in?callbackUrl=%2Fcommunities`
  - `/c/some-community/admin` →
    `/sign-in?callbackUrl=%2Fc%2Fsome-community%2Fadmin`
  - The sign-in page has only one way in, a **"Continue with Google"** button.
  - The console shows 0 errors and 0 warnings. A screenshot is saved.

  (One small fix for later: my setup doc calls the button "Sign in with Google",
  but it actually says "Continue with Google". I'll correct the doc.)

  **Step B is yours.** In the Chrome window Playwright opened, click **Continue
  with Google** and finish signing in. Tell me when you're done. I'll then find
  your admin community on `/communities`, so I won't need the ID from you, and
  carry on with steps C–E.
```

> **Annotation:** I asked to run the demo in this same session rather than a new one. Claude generated its own test images with a short Python script (its first attempt had a bug and failed, and it fixed it on the next try). It then used the Playwright tools to open `/communities` and an admin URL while signed out, and both redirected to sign-in with the right `callbackUrl`. It also noticed that the button says "Continue with Google", not "Sign in with Google" as its own guide said, and fixed the guide later. Step B, signing in with Google in the Playwright browser window, was the only step I had to do.

## 5. Steps B–E: submit, approve and check the listing

```text
❯ done step B

  Called playwright (ctrl+o to expand)

⏺ You're signed in and landed on `/communities`, which is the callback target.
  You're an **Admin** of Fenway Neighbors. Step C: the bad file first (AC2),
  then the real one.

  Called playwright 16 times, ran 1 shell command, did not run 1 call (ctrl+o to expand)

⏺ **AC1 passed.** The valid PNG was accepted and an **empty** details form
  appeared (Title, Description, Category, Condition). Now filling it in:

  Called playwright 9 times (ctrl+o to expand)

⏺ Both snapshots caught the loading state (Suspense fallbacks). I'll redo each
  one and wait for loading to finish:

  Called playwright 9 times (ctrl+o to expand)

⏺ The same pattern again: the text showed up, then the page went back to
  "Loading your listings…". I'll wait and look again, and note this as an
  observation:

  Called playwright 11 times (ctrl+o to expand)

⏺ The approval worked. The queue now reads "1 waiting", the MCP listing has left
  it, and "shoes" is untouched. Step E: check what members see.

  Called playwright 4 times (ctrl+o to expand)

⏺ Still loading after 10 s. Earlier this page took about 14 s. I'll wait for the
  listing title itself:

  Called playwright 3 times (ctrl+o to expand)

⏺ **AC6 passed.** "MCP demo: cordless drill" is now first on the community
  listings page, and "shoes" is still hidden. Last check, My listings:

  Called playwright 5 times (ctrl+o to expand)

⏺ That wait matched the words "My listings" in the page title too early. I'll
  wait for the listing row instead:

  Called playwright 3 times (ctrl+o to expand)

⏺ **AC9 passed.** The listing is labelled **Live** and its title now links to
  the item page. "shoes" still shows Awaiting review. Final console check across
  the whole session:

  Called playwright 2 times, ran 2 shell commands, read 2 files, wrote 1 file, made 3 edits (ctrl+o to expand)
  ⎿  docs/mcp/demo-us2-run.md, docs/mcp/playwright-mcp.md
```

> **Annotation:** After I signed in, Claude found my admin community (Fenway Neighbors) from the page itself instead of asking me for the ID. The first file upload was refused by Playwright MCP because the test files were outside the project folder, so Claude copied them into the gitignored `.playwright-mcp/fixtures/` folder and carried on. The rejected fake PNG (AC2), the empty details form after a real upload (AC1), the review queue and the approval all behaved as specified. Several snapshots caught "Loading…" placeholders and one wait matched the page title too early. Claude said so each time and waited for the real content, rather than counting a loading screen as a pass.

## 6. The results and what was left behind

```text
⏺ I ran the demo in this session and all 15 checks passed. Claude drove the
  browser through the Playwright MCP tools, and the only manual step was your
  Google sign-in.

  | Stage | Result |
  | --- | --- |
  | A: signed out | `/communities` and an admin page both sent me to sign-in, and the sign-in page offers only Google |
  | Signed in | Visiting a community that doesn't exist gave a 404, as it should |
  | C: submit a listing | A text file disguised as `.png` was rejected. A real PNG gave an empty details form. After saving, the listing showed "awaiting review", was hidden from members, and My listings marked it pending |
  | D: admin review | The queue listed oldest first with photo, lender and time waiting, plus a "Your listing" badge. Approve worked and the queue went from 2 to 1 |
  | E: after approval | The listing showed on the community page and was labelled **Live** in My listings |

  Three checks weren't covered because they need a 24-hour-old listing, a second
  account, or a decision you can't undo: the "Waiting over 24h" marker,
  rejecting a listing, and refusing a non-admin. The database test suites cover
  those.

  **Findings:**
  - **Slow first loads in dev:** pages took 10–15 seconds the first time, and
    the "Loading…" placeholder disappeared and came back before the real content
    showed. That's most likely the dev server compiling each page. I haven't
    checked a production build.
  - **Performance hint:** Next.js suggests loading the first photo in the admin
    queue eagerly. This is minor and not a bug.
  - **Upload restriction:** Playwright MCP only uploads files from inside the
    project folder. I kept the test files in the gitignored
    `.playwright-mcp/fixtures/` and added this to the setup doc.
  - **No app errors in the console:** the three errors logged were two from
    Google's own sign-in page and the expected 404 above.

  **Before you commit:**
  - **Leftover data:** the demo left a published listing, "MCP demo: cordless
    drill", in Fenway Neighbors, and its photo in your Cloudinary dev account. I
    didn't delete anything, so remove them if you don't want them. Your "shoes"
    listing is untouched and still awaiting review.
  - **Your name in screenshots:** it appears as "Listed by Aarushi Kaushik" in
    `d1-admin-queue.png` and `d2-after-approve.png`. No email is visible in any
    screenshot. Decide whether to keep those two as they are.

  **Files** (lint passes; the raw Playwright output folder is correctly left out
  of git):
  - `.mcp.json` (new): the server config.
  - `docs/mcp/playwright-mcp.md` (new): the setup guide. I corrected the button
    name to "Continue with Google" and added the upload rule and dev-server
    tips.
  - `docs/mcp/demo-us2-run.md` (new): the run log with a pass/fail table and
    embedded screenshots.
  - `docs/mcp/screenshots/` (new): 8 images.
  - `.gitignore`, `README.md`, `CLAUDE.md`: small additions.

  Suggested commit message: `docs(mcp): add Playwright MCP setup and US-2 demo
  run`
```

> **Annotation:** The summary separates what was checked in the browser from what wasn't (the 24-hour marker, rejecting a listing, refusing a non-admin), and gives the reason for each gap. Two points needed my decision before committing. The demo left a real published listing and its photo in my Cloudinary dev account, and Claude didn't delete anything. My display name appears in two screenshots. I committed all eight screenshots. The slow first loads are recorded as dev-mode compilation "most likely", and not checked with a production build. That is still unverified.

## 7. Writing the PR description

```text
❯ write PR description

  Ran 2 shell commands (ctrl+o to expand)

⏺ I wrote the description from your commit `54cece7` on
  `feature/add-playwright-mcp`, which changes 14 files and adds 200 lines with
  no app code. The repo has no PR template, so I followed the security checklist
  in `docs/security.md` §14. Paste it into GitHub when you open the PR:

  ---

  **Title:** `docs(mcp): add Playwright MCP setup and US-2 demo run`

  ```markdown
  ## Summary

  Connects a **Playwright MCP server** to our Claude Code setup so Claude can drive a real browser against the **local dev server** to check acceptance criteria. Also adds setup docs and a recorded end-to-end run of US-2 (photo listing → admin review → live).

  This covers the course's MCP requirement: a working server config, at least one complete workflow run through it, and setup docs someone else can follow.

  **Docs, config and screenshots only. No app code, schema, migrations, dependencies or `next.config.ts` changes.**

  ## What's included

  | File | Purpose |
  | --- | --- |
  | `.mcp.json` | Project-scoped `playwright` server, created with `claude mcp add --scope project`. Pinned to `@playwright/mcp@0.0.86`, Chrome, output to `.playwright-mcp/` |
  | `docs/mcp/playwright-mcp.md` | Setup guide: prerequisites, the exact command, how to check it works, the manual Google sign-in step, a demo prompt to reuse, safety rules, troubleshooting |
  | `docs/mcp/demo-us2-run.md` | Run log: results for each criterion, findings, data left behind, screenshots |
  | `docs/mcp/screenshots/*.png` | 8 screenshots, one per demo stage |
  | `.gitignore` | Ignores `/.playwright-mcp/` (raw screenshots, page snapshots, console logs, test files) |
  | `README.md`, `CLAUDE.md` | Short pointers to the setup guide. `CLAUDE.md` notes it's for the local dev server only |

  ## How to reproduce

  1. Pull this branch and restart Claude Code in the repo. Approve the `playwright` project server when asked.
  2. Run `claude mcp list`. It should show `playwright: npx -y @playwright/mcp@0.0.86 … ✔ Connected`.
  3. Run `npm run dev`. Then follow "Reproducing the demo" in `docs/mcp/playwright-mcp.md`. Signing in with Google is the one manual step. We can't automate OAuth, and this PR adds no test-only way around it (D14 is still open).

  ## Demo results (2026-12-06, local dev): 15 checks, 15 passed

  | Area | Criteria | Result |
  | --- | --- | --- |
  | Signed-out pages redirect to `/sign-in` with a `callbackUrl`. Only Google sign-in is offered | US-1 AC1, AC2 | ✅ |
  | A community that doesn't exist returns 404 when signed in | US-1 AC3 | ✅ |
  | A text file disguised as `.png` is rejected with a clear error | US-2 AC2 | ✅ |
  | A valid PNG goes to Cloudinary, then an empty details form appears | US-2 AC1 | ✅ |
  | Saving holds the listing for review: the "awaiting review" message shows and members can't see it | US-2 AC3 | ✅ |
  | The admin queue is oldest first and shows photo, details, lender and time waiting | US-2 AC4 | ✅ |
  | Self-review is allowed and marked "Your listing" | US-2 AC8 | ✅ |
  | After approval, the listing is live on the community page and labelled "Live" in My listings | US-2 AC6, AC9 | ✅ |

  **Not checked in the browser:** AC5 (the 24-hour marker), AC7 (reject) and the non-admin denial in AC8. They need a 24-hour-old listing, a second account, or a decision that can't be undone. The existing database test suites cover them.

  ## Findings (follow-ups, not fixed here)

  - **LCP hint:** Next.js suggests `loading="eager"` (or `priority`) for the first photo in the admin queue. This is a performance hint, not a bug.
  - **Slow first loads in dev:** first visits took 10–15 s, and the Suspense fallback showed, went away and came back before content appeared. Probably dev-mode compilation. Not checked yet with `npm run build && npm run start`.
  - **No app errors in the console.** The only errors logged came from Google's sign-in page, plus the expected 404.

  ## Safety notes

  - **Local dev only.** The docs say never to point it at production or a shared deployment.
  - The browser profile holds the signer's Google session. It's kept outside the repo and never committed.
  - The version is pinned, not `@latest`. Upgrades should be deliberate PRs (security.md §13).
  - Playwright MCP only uploads files from inside the project, so test files live in the gitignored `.playwright-mcp/fixtures/`.
  - Screenshots show no emails or secrets. The two admin-queue screenshots show the lender's display name.
  - Page content is treated as untrusted data. Claude follows no instructions found in pages.
  - **Leftover data:** the run created one published listing, "MCP demo: cordless drill", in the local Fenway Neighbors community, and its photo in the Cloudinary dev account. Nothing was deleted.

  ## Security checklist (security.md §14)

  - [x] No new Server Actions, route handlers or pages (N/A for auth and validation items)
  - [x] No AI calls added
  - [x] No secrets or PII in logs, fixtures or commits (screenshots reviewed)
  - [x] No `.env*` files read, changed or committed
  - [x] No migrations, data deletion or destructive operations
  - [x] New tooling approved by the human: Playwright MCP was requested for this task, is pinned, and isn't added to `package.json`
  - [x] No `next.config.ts` changes

  ## Verification

  - `claude mcp list` → `playwright … ✔ Connected`
  - `npm run lint` → passes
  - `git check-ignore .playwright-mcp/fixtures/test-drill.png` → ignored by `.gitignore:52`

  ---

One open choice: the "Safety notes" section mentions your display name in the
two admin-queue screenshots. If you'd rather blur those two images or drop
them before opening the PR, update that line to match.
```

> **Annotation:** I committed the work myself as `54cece7` and asked for a PR description. Claude read the commit and branch diff, noted that the repo has no PR template, and used the security checklist from `docs/security.md` §14 instead. The description repeats the demo results, the criteria that weren't checked, the leftover data and the safety notes, so a reviewer doesn't have to open the run log to see the limits. I opened PR #60 with it.

## Commit history (`feature/add-playwright-mcp`)

| Commit | Message |
| --- | --- |
| `54cece7` | add Playwright MCP setup and US-2 demo run |

Merged into `main` through PR #60. The commit message I used dropped the `docs(mcp):` prefix that Claude suggested.

## Reflection on the workflow

**What the MCP connection added.** Our unit and database tests already covered US-2, but nothing had driven the real app in a browser. This run was also the manual browser check for my US-2 update in PR #59, which the `/review-pr` review had flagged (finding L2 in `../review-pr/pr-59-review-v2.md`). Playwright MCP let Claude check the acceptance criteria against the running dev server, with screenshots, page snapshots and console output as evidence. It also caught a small doc mistake (the button label) that no test would have found.

**What I directed rather than accepted.** I chose Playwright and the project scope, ran `claude mcp add` myself, did the Google sign-in myself, and decided to run the demo in the same session. Claude's plan kept sign-in manual instead of adding a test-only login, which matches our open D14 decision.

**Guardrails that showed up.** Three calls were refused during the session: reading `.env.example`, a shell append to `.gitignore`, and a file upload from outside the project folder. Each time Claude used an allowed route instead of trying to get around the rule.

**What isn't verified.** AC5 (the 24-hour marker), AC7 (rejecting a listing) and the non-admin denial weren't run in the browser. They rely on the database tests. The slow first page loads haven't been checked against a production build. The demo listing and its Cloudinary photo are still in my dev data.
