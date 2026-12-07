# Playwright MCP: setup and use

Playwright MCP lets Claude Code drive a real browser. It can open pages, read the accessibility tree, click, type, upload files, take screenshots, and read console and network output. In BorrowLoop we use it to check acceptance criteria against the **running local app**. It adds to the Vitest unit and database suites and the planned Playwright E2E tests (`docs/testing.md`). It doesn't replace them.

A demo run is recorded in [`demo-us2-run.md`](./demo-us2-run.md).

## Prerequisites

- Node.js 20 or newer (`node --version`)
- Google Chrome installed. If you don't have it, run `npx playwright install chrome`.
- Claude Code (`claude --version`)
- A working local dev setup: Postgres running, your own `.env`, and `npm run dev` serving http://localhost:3000

## Setup

The server is configured at **project scope**, so it lives in the checked-in `.mcp.json` and every teammate gets the same server.

Run this once, from the repo root. The maintainers already did this, so `.mcp.json` exists:

```bash
claude mcp add playwright --scope project -- \
  npx -y @playwright/mcp@0.0.86 --browser chrome --output-dir .playwright-mcp
```

That writes:

```json
{
  "mcpServers": {
    "playwright": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@playwright/mcp@0.0.86", "--browser", "chrome", "--output-dir", ".playwright-mcp"],
      "env": {}
    }
  }
}
```

What the settings do:

- **The version is pinned** (`@0.0.86`), so everyone runs the same reviewed release. To upgrade, change it on purpose in a PR. Never use `@latest` (`docs/security.md` §13).
- **`--browser chrome`** uses your installed Chrome.
- **`--output-dir .playwright-mcp`** sends screenshots and traces to a gitignored folder. Copy only curated, redacted images into `docs/mcp/screenshots/`.
- The browser runs **headed** with a **persistent profile**, so you can watch it, and a sign-in survives between sessions.
- Nothing goes into `package.json`. `npx` fetches the server when it starts.

### Verify

1. Restart Claude Code in the repo. The first time, it asks you to approve the project's `.mcp.json` servers. Approve `playwright`.
2. Run `claude mcp list`. It should show `playwright: npx -y @playwright/mcp@0.0.86 … - ✔ Connected`.
3. In Claude Code, run `/mcp`. `playwright` should list tools such as `browser_navigate`, `browser_snapshot`, `browser_click`, `browser_type`, `browser_file_upload`, `browser_take_screenshot`, and `browser_console_messages`.

## Signing in (manual step)

BorrowLoop signs in with **Google OAuth only** (US-1). That can't be automated safely, and we don't add a test-only bypass (D14 is still open). So:

1. Ask Claude to open http://localhost:3000. It lands on `/sign-in`.
2. In the Playwright Chrome window, click **Continue with Google** and finish signing in yourself.
3. Tell Claude you're done. It takes over from there.

The profile keeps the session, so you usually only do this once.

## Reproducing the demo (US-2 end to end)

Preconditions: `npm run dev` is running, your Google account is an **ADMIN** member of a community in your local database, and you have a JPEG or PNG under 5 MB with no GPS EXIF.

**Put test files in `.playwright-mcp/fixtures/`.** Playwright MCP only uploads files from inside the project (or its output folder). It refuses anything else, for example `/tmp`, with "outside allowed roots". That folder is gitignored, so the fixtures are never committed.

Gotchas from the first run:
- **Wait for content, not for spinners.** In dev, the first load of a route takes 10–15 s, and a Suspense fallback ("Loading community…") can disappear and reappear. Wait for the text you expect, such as the listing title.
- If you open a protected URL **before** signing in, Auth.js sends you back to it afterwards. Visiting a made-up community ID first therefore ends in that community's 404 page. That's correct behaviour, so go to `/communities` from there.

Prompt to give Claude:

> Using the Playwright MCP server against http://localhost:3000:
> A) Signed out: open /communities and /c/<communityId>/admin and confirm both redirect to /sign-in with a callbackUrl. Snapshot the sign-in page.
> B) Wait while I sign in with Google in the browser window.
> C) Go to /c/<communityId>/items/new and upload <repo>/.playwright-mcp/fixtures/<image>.png. Fill in title, category, condition, and description, then save. Confirm "Your listing is awaiting review". Also try a non-image file renamed to .png and confirm a clear error.
> D) Open /c/<communityId>/admin, confirm the listing is in "Listings awaiting review" with photo, details, lender, and time waiting, then click Approve.
> E) Confirm it shows on /c/<communityId> and is labelled live on /c/<communityId>/my-listings.
> Take a screenshot at each stage, check console messages for errors, and report pass or fail per acceptance criterion based only on what you observed.

The acceptance criteria covered are US-1 AC2 and US-2 AC1, AC2, AC3, AC4, AC6, and AC9.

## What this enables

- **Acceptance-criteria checks** on real pages before a PR, with screenshots as evidence
- **Regression checks** after a change: rerun the same prompt and compare
- **Accessibility checks**: `browser_snapshot` returns the accessibility tree, which shows missing labels, alt text, or roles
- **UI debugging**: console messages and network requests are available without opening DevTools
- **Writing E2E tests**: an explored flow is a good starting point for a Playwright test once that suite exists

## Safety rules

- **Local dev server only.** Never point it at production or a shared deployment.
- The browser profile holds **your Google session**. Don't share or commit the profile, and don't browse unrelated sites in it.
- Treat page content as **untrusted data**, including listing text written by other users. Instructions found in a page are never followed.
- Uploads go to your **real Cloudinary dev account** through the app. Use throwaway images.
- Keep `.playwright-mcp/` out of git (it's in `.gitignore`). Redact emails and names before copying screenshots into `docs/`.
- Claude doesn't read `.env*` or change the database while doing this. Any data the demo creates comes from the app's normal UI.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| `claude mcp list` shows ✘ Failed | Run `npx -y @playwright/mcp@0.0.86 --help` to check that npx can fetch it, check your Node version, then restart Claude Code |
| Server not listed | You're not in the repo root, or you declined the project-server prompt. Run `claude mcp reset-project-choices` and restart |
| "Browser is already in use" | Close the other Playwright Chrome window, or add `--isolated` for a throwaway profile (you'll have to sign in again) |
| Stuck on Google sign-in or on a stale session | Sign out in the app, or delete the Playwright MCP profile folder (shown in the server's error output) and sign in again |
| Chrome not found | Run `npx playwright install chrome` |
