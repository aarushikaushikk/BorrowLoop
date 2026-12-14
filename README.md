# BorrowLoop

**A free community lending platform for university students and neighbors.** Members lend each other tools, textbooks, cameras and small appliances for a few days instead of everyone buying their own.

BorrowLoop is the AI Coding Project 3 application by Pranav Sirnapalli and Aarushi Kaushik. It was built with [Claude Code](https://claude.com/claude-code) using a human-controlled, test-driven workflow.

> **Live application:** **<https://borrowloop-blond.vercel.app>** (Vercel production). Sign-in uses Google. See [Deployment](#deployment) for what has and hasn't been verified.

---

## Contents

- [The problem](#the-problem)
- [Deployment](#deployment)
- [Project status](#project-status)
- [Roles and features](#roles-and-features)
- [Technology stack](#technology-stack)
- [System architecture](#system-architecture)
- [Getting started](#getting-started)
- [Testing](#testing)
- [CI/CD](#cicd)
- [Security architecture](#security-architecture)
- [Claude Code development workflow](#claude-code-development-workflow)
- [Repository layout](#repository-layout)
- [Documentation](#documentation)
- [Final deliverable links](#final-deliverable-links)
- [Contributors](#contributors)

---

## The problem

Most households own a drill that gets used a few minutes a year. Students buy a textbook for one semester and a camera for one trip. Lending between neighbors already happens, but it relies on group chats where nobody knows what's available, when it's free, or whether the borrower is trustworthy.

BorrowLoop gives a community (a dorm, a campus or a neighborhood) a shared, private catalog:

- **Listings are visible only to members** of the same community.
- **Availability is enforced:** lenders block dates, and approved loans reserve them, so double bookings are rejected on the server.
- **Every new listing is reviewed** by a community admin before other members can see it.
- **Loans are free.** v1 has no payments, deposits or fees. Hand-offs happen in person.

## Deployment

**Live application: <https://borrowloop-blond.vercel.app>**

| Piece | Setup |
| --- | --- |
| Hosting | Vercel, with separate **Production** and **Preview** environments |
| Database | PostgreSQL on Neon, with **separate databases for Production and Preview**. Prisma 7.10.1 applied all **nine** current `main` migrations (`prisma/migrations/`) to both |
| Authentication | Auth.js with Google OAuth |
| Images | Cloudinary |
| Scheduled job | Daily due-date reminders through a protected cron endpoint ([`vercel.json`](vercel.json)) |

**Verified so far**

- **Production Google sign-in works.**
- **Fenway Neighbors**, the first production community, was initialized with an existing authenticated administrator.
- An **automated Vercel preview deployment through GitHub Actions** succeeded. Preview URL: <https://borrowloop-k4pzvqap6-pranav-sirnapallis-projects.vercel.app>. Preview is protected by Vercel authentication, so it needs a Vercel login to open.

**Not yet verified:** automated production deployment from the pipeline, and automated Claude PR review authentication (see [CI/CD](#cicd)). Extensive live functional testing of the production site hasn't been done. Credentials and connection strings are held only in Vercel, GitHub and local environment variables, never in this repository.

## Project status

_Snapshot: pull request statuses checked on 2026-12-14._

The required stories are spread across three sprints (Nov 19 to Dec 15, 2026). The table separates what is **merged into `main`** (and so part of the deployed app) from what is **open for review** and what is **not started**. Nothing in the "Open" rows is on `main` until its pull request is reviewed and merged.

| Story / task | Status | Where |
| --- | --- | --- |
| US-1: Google sign-in and community membership | ✅ Merged | [#37](https://github.com/aarushikaushikk/BorrowLoop/pull/37) |
| US-2: Photo listing with admin review | ✅ Merged | [#39](https://github.com/aarushikaushikk/BorrowLoop/pull/39), [#59](https://github.com/aarushikaushikk/BorrowLoop/pull/59) |
| US-2 / #57: In-app notifications for listing review | ✅ Merged | [#62](https://github.com/aarushikaushikk/BorrowLoop/pull/62) |
| US-3: Lender-blocked availability | ✅ Merged | [#44](https://github.com/aarushikaushikk/BorrowLoop/pull/44) |
| #58: Availability on listings awaiting review | ✅ Merged | [#63](https://github.com/aarushikaushikk/BorrowLoop/pull/63) |
| US-4: Plain-words search and open requests (no AI) | ✅ Merged | [#69](https://github.com/aarushikaushikk/BorrowLoop/pull/69) |
| US-5: Request and approve or decline a loan | ✅ Merged | [#47](https://github.com/aarushikaushikk/BorrowLoop/pull/47) |
| US-5 / #11: Notify the borrower when a request is declined | ✅ Merged | [#65](https://github.com/aarushikaushikk/BorrowLoop/pull/65) |
| US-6 / #12: Loan lifecycle (pickup, return, cancel), reminders, overdue | ✅ Merged | [#66](https://github.com/aarushikaushikk/BorrowLoop/pull/66) |
| US-7: Ratings and per-community trust scores | ✅ Merged | [#70](https://github.com/aarushikaushikk/BorrowLoop/pull/70) |
| US-9: Loan chat (polling, unread counts, read-only closed threads) | ✅ Merged | [#72](https://github.com/aarushikaushikk/BorrowLoop/pull/72) |
| US-8: Moderation and listing reports | 🔄 Implemented, **pending integration** in an open PR | [#71](https://github.com/aarushikaushikk/BorrowLoop/pull/71) |
| #15: Claude Code hooks | ✅ Merged | [#68](https://github.com/aarushikaushikk/BorrowLoop/pull/68) |
| #25: Custom Claude Code sub-agents | ✅ Merged | [#64](https://github.com/aarushikaushikk/BorrowLoop/pull/64) |
| #27: Full CI/CD pipeline and security gates | 🔄 Open; 8 checks pass, the automated Claude PR review fails, production deployment is skipped | [#67](https://github.com/aarushikaushikk/BorrowLoop/pull/67) |
| #28: Playwright E2E test cases | ✅ Merged | [#73](https://github.com/aarushikaushikk/BorrowLoop/pull/73) |
| Idempotent production community initialization script | ✅ Merged | [#74](https://github.com/aarushikaushikk/BorrowLoop/pull/74) |
| US-10: Private pickup map (optional) · Borrow Match agent (optional) | ⏳ **Not implemented** | — |
| #29: README, blog post, video, reflections, showcase form | 🔄 In progress (this README) | — |

Statuses come from GitHub as of the snapshot date and can change. Re-check the pull requests for anything marked open.

## Roles and features

One account can be both **lender** and **borrower**. The role depends on the action. **Community admin** is a per-community role stored on the membership.

| Role | What they can do on `main` today |
| --- | --- |
| **Any signed-in user** | Sign in with Google (any domain), browse open communities and join one as a member, and read their own notifications. |
| **Lender** | Upload a JPEG or PNG under 5 MB, fill in title, category, condition and description, submit the listing for review, follow it on **My listings** (awaiting review, live, or rejected with reason and note), block and unblock dates, and approve or decline loan requests. |
| **Borrower** | See the community's approved listings and their unavailable dates, and request an item for a date range that doesn't overlap blocked dates or approved loans. Borrowers can't request their own items. |
| **Community admin** | Review the queue of new listings (oldest first, marked when waiting over 24 hours), and approve or reject with a fixed reason. Decisions are final and recorded. Admins are notified of new submissions, and lenders are notified of the decision. |

Also merged and deployed from `main`:

- **Search (US-4):** plain-words search with keywords, a small synonym table and dates read from the text, plus open requests that notify the community's other members. No AI.
- **Loan lifecycle (US-6):** a **My loans** page, lender-confirmed pickup and return, borrower cancellation, a computed overdue indicator, and daily due-tomorrow reminders from a protected scheduler endpoint. The decline notification (#11) is included.
- **Ratings (US-7):** both participants of a returned loan rate each other once, 1 to 5. A trust score appears after three ratings.
- **Loan chat (US-9):** one thread per loan request, readable only by the two participants, with polling every 3 seconds and unread counts.

**Pending integration:** US-8 moderation and reports is implemented in [PR #71](https://github.com/aarushikaushikk/BorrowLoop/pull/71) and is not on `main` yet. **Not implemented:** US-10 private pickup map and the Borrow Match agent.

Full requirements and acceptance criteria: [`docs/PRD.md`](docs/PRD.md).

### A note on AI in the app

The original plan used the Claude API for photo-to-listing, listing safety checks and natural-language search. **The team removed it on 2026-12-06** (US-2, [#7](https://github.com/aarushikaushikk/BorrowLoop/issues/7)): lenders now fill in listings by hand and a human admin reviews every one. **The running app makes no AI calls.** Claude was used to *build* BorrowLoop, as described in [the Claude Code workflow section](#claude-code-development-workflow).

## Technology stack

| Layer | Technology |
| --- | --- |
| Framework | Next.js 16.4 (App Router, Server Components, Server Actions, `cacheComponents`), React 19.3 |
| Language | TypeScript (`strict: true`) |
| Styling | Tailwind CSS v4 through the `@tailwindcss/turbopack` loader |
| Authentication | Auth.js v5 (`next-auth` beta) with Google OAuth and the Prisma adapter |
| Database | PostgreSQL (Neon) with Prisma ORM 7.10.1 (`@prisma/adapter-pg`) |
| Images | Cloudinary |
| Validation | Zod 4 |
| Testing | Vitest 5, Testing Library, `@vitest/coverage-v8`. Playwright E2E tests were merged with [PR #73](https://github.com/aarushikaushikk/BorrowLoop/pull/73) and run in CI through [PR #67](https://github.com/aarushikaushikk/BorrowLoop/pull/67) |
| Tooling | ESLint 9 (`eslint-config-next`), GitHub Actions |
| Hosting | Vercel (Production and Preview) |

## System architecture

```mermaid
flowchart LR
    subgraph Client["Browser"]
        UI["Server-rendered pages<br/>+ small Client Components"]
    end

    subgraph Vercel["Next.js 16 app on Vercel (Production + Preview)"]
        Proxy["proxy.ts<br/>session-cookie redirect<br/>community 403 / 404 gate"]

        subgraph Entry["Entry points"]
            Pages["Server Components<br/>(inside Suspense)"]
            Actions["Server Actions<br/>(forms and mutations)"]
            Routes["Route handlers<br/>/api/auth/*, chat polling,<br/>protected reminder cron"]
        end

        subgraph Server["src/server (server-only)"]
            Auth["auth/<br/>requireUser, guards,<br/>community access"]
            Zod["lib/validation<br/>Zod schemas"]
            Domain["domain/<br/>pure rules: booking overlap,<br/>access decisions"]
            DAL["dal/<br/>scoped Prisma queries,<br/>transactions"]
            Notifier["notifications/<br/>Notifier"]
            Images["images/<br/>magic-byte and size checks"]
        end
    end

    Google["Google OAuth"]
    DB[("Neon PostgreSQL<br/>Prisma ORM<br/>separate Production and Preview")]
    Cloudinary["Cloudinary<br/>item photos"]
    GH["GitHub Actions<br/>CI/CD"]

    GH -.->|"preview deploy"| Vercel
    UI -->|"HTTPS"| Proxy
    Proxy --> Pages
    Proxy --> Actions
    UI -->|"OAuth redirect"| Routes
    Routes <-->|"Auth.js"| Google

    Pages --> Auth
    Actions --> Auth
    Actions --> Zod
    Auth --> DAL
    Zod --> Domain
    Domain --> DAL
    DAL --> Notifier
    Notifier --> DB
    DAL --> DB
    Actions --> Images
    Images -->|"validated files only"| Cloudinary
```

The dashed GitHub Actions edge is the preview deployment verified in [PR #67](https://github.com/aarushikaushikk/BorrowLoop/pull/67)'s branch. Automated production deployment is still pending.

Every request follows the same order: **authenticate → validate → authorize → apply domain rules → access data**. `proxy.ts` is an extra early gate, not the only check: every page, Server Action and route handler authorizes again on its own.

```mermaid
sequenceDiagram
    actor B as Borrower
    participant SA as Server Action
    participant G as Guards
    participant D as Domain rules
    participant DB as PostgreSQL

    B->>SA: Request item for dates
    SA->>G: requireUser() + active membership
    G->>DB: Read membership for the session user
    SA->>SA: Zod-validate form data
    SA->>D: decideLoanRequest (own item? valid range?)
    SA->>DB: Transaction: lock item, check overlap with<br/>blocked dates and approved loans, insert request
    DB-->>SA: created / unavailable / not found
    SA-->>B: User-safe result message
```

Data model, guards and design decisions: [`docs/architecture.md`](docs/architecture.md). Schema: [`prisma/schema.prisma`](prisma/schema.prisma).

## Getting started

### Prerequisites

- Node.js 24 (the version CI uses)
- A PostgreSQL database for development, and a separate one for database tests
- A Google Cloud OAuth client (web application)
- A Cloudinary account

### 1. Install

```bash
git clone https://github.com/aarushikaushikk/BorrowLoop.git
cd BorrowLoop
npm ci          # also runs `prisma generate` (postinstall)
```

### 2. Configure environment variables

Copy the template and fill in your own values. `.env*` files are gitignored. Never commit them.

```bash
cp .env.example .env
```

The application code reads these variables:

| Variable | Used for |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string for the app |
| `AUTH_SECRET` | Auth.js session encryption (any long random string, for example from `openssl rand -base64 32`) |
| `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` | Google OAuth client |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Photo uploads, and the `next/image` remote pattern |
| `TEST_DATABASE_URL` | Database test suites only. Put it in `.env.test`, which is the only file the test config reads |

In the Google Cloud console, add `http://localhost:3000/api/auth/callback/google` as an authorized redirect URI.

All of these are server-only. None use the `NEXT_PUBLIC_` prefix.

### 3. Set up the database

```bash
npm run db:migrate   # apply Prisma migrations to DATABASE_URL
npm run db:seed      # optional: a demo community with two users and sample items
```

`db:seed` is safe to re-run. It upserts its own rows and never deletes anything.

### 4. Run

```bash
npm run dev          # http://localhost:3000
```

### All scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` / `npm run start` | Production build (includes type-checking) and serve |
| `npm run lint` | ESLint |
| `npx tsc --noEmit` | Type-check (run `npx next typegen` first on a fresh checkout) |
| `npm test` | Unit tests (`src/**`). Never touches a database |
| `npm run test:watch` | Unit tests in watch mode |
| `npm run test:db` | Database suites (`prisma/**`) against `TEST_DATABASE_URL` |
| `npm run test:coverage` | Both projects, with V8 coverage |
| `npm run db:migrate` / `db:deploy` | Create and apply migrations (dev) / apply only (deploy) |
| `npm run db:seed` / `db:studio` | Seed demo data / open Prisma Studio |

## Testing

Tests are split into two Vitest projects so the everyday command can't reach a database:

| Project | Command | Covers |
| --- | --- | --- |
| `unit` | `npm test` | Zod schemas, domain rules (booking overlap, access decisions), guards, Server Actions and DAL functions with injected fakes, and rendered markup |
| `db` | `npm run test:db` | Real PostgreSQL: cross-user and cross-community isolation, admin access, listing review races, loan request locking, notifications |

Testing priorities follow the security risks: authorization first, then input validation, date overlap, loan state transitions and upload validation. Cloudinary is always mocked. Unit tests never call external services. Database suites skip when `TEST_DATABASE_URL` isn't set, and the team runs them by hand.

### Verified results (December 14, 2026)

Recorded from the CI/CD branch ([PR #67](https://github.com/aarushikaushikk/BorrowLoop/pull/67)) at commit `33ccf61`:

| Metric | Result |
| --- | --- |
| Unit test files passed | 91 |
| Unit tests passed | 1,776 |
| Statement coverage | 87.09% |
| Branch coverage | 84.99% |
| Function coverage | 86.86% |
| Line coverage | 87.22% |

All four reported unit coverage metrics exceed the project's **70%** requirement. Command:

```bash
npx vitest run --project unit --coverage
```

**Database integration tests:** the first integrated CI run against a PostgreSQL service container passed **389 of 390** tests, including all **40** US-9 database tests. The one failure was an outdated strict assertion that was missing `requestId` after US-9. The fix is commit `8c49227` on PR #67. After the `requestId` assertion correction, the **PostgreSQL integration job passes in GitHub Actions** on PR #67. The isolated `src/auth.test.ts` run also passed all 3 tests.

**End-to-end:** the Playwright test cases were merged with [PR #73](https://github.com/aarushikaushikk/BorrowLoop/pull/73), and the automated Playwright E2E job passes on [PR #67](https://github.com/aarushikaushikk/BorrowLoop/pull/67). Coverage enforcement in CI isn't verified here.

Strategy and TDD checkpoints: [`docs/testing.md`](docs/testing.md).

## CI/CD

**On `main` today** ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)), on every pull request to `main` and every push to `main`:

1. `npm ci`
2. `npm run lint`
3. `npx next typegen` (generates the route types that a fresh checkout lacks)
4. `npx tsc --noEmit`
5. `npm run build`

The workflow has read-only repository permissions, doesn't persist checkout credentials, and cancels superseded runs.

**Implemented in [PR #67](https://github.com/aarushikaushikk/BorrowLoop/pull/67) (still open, not merged into `main`):** eight pipeline stages. Latest PR checks: 8 successful, 1 failing (the automated Claude PR review) and 1 expected skipped (production deployment).

| # | Stage | Status |
| --- | --- | --- |
| 1 | Lint and formatting | Implemented |
| 2 | Type checking | Implemented |
| 3 | Unit and PostgreSQL integration testing (disposable PostgreSQL service container) | **Verified**: PostgreSQL integration tests pass in GitHub Actions ([see Testing](#testing)) |
| 4 | Automated Playwright E2E | **Verified**: the E2E job passes in CI |
| 5 | Dependency audit (`npm audit`) | Implemented |
| 6 | Automated Claude C.L.E.A.R. PR review | Implemented. **The check currently fails on PR #67** |
| 7 | Vercel preview deployment | **Verified**: an automated preview deployment succeeded |
| 8 | Vercel production deployment | Implemented. **Automated production deployment is still pending** |

Implementing a stage isn't the same as verifying it. Only the items marked **Verified** have been observed working.

**Security scanning in the pipeline (also in PR #67):** **Gitleaks** scans for committed secrets and **CodeQL** performs static analysis. Dependency audit is stage 5. These checks guard the same rules as [`docs/security.md`](docs/security.md).

**A genuine Gitleaks catch.** A synthetic test credential blocked a merge commit. It was investigated, replaced, and addressed with **one narrowly scoped exception for that historical fingerprint** so the old commit stops re-triggering. No security gate was disabled.

## Security architecture

Broken access control is the top risk for an app that holds names, loans and messages for people who share physical spaces. The main controls:

| Concern | Control |
| --- | --- |
| Authentication | Auth.js with Google only. OAuth tokens are discarded after sign-in because the app never calls Google APIs. |
| Defense in depth | `proxy.ts` redirects signed-out users and returns 404 or 403 for community paths before streaming begins. Each page, Server Action and route handler still authorizes on its own. |
| Community isolation | Queries filter by the session user's memberships **in the query itself**, never by fetching first and checking afterward. Membership and role are read from PostgreSQL on each request, never trusted from the session token. Non-members get 404, so other communities' data isn't revealed. Members on admin pages get 403. |
| Server-derived identity | `ownerId`, `borrowerId`, lender, reviewer, status and community come from the session and the database, never from form fields. |
| Concurrency | Loan approval and listing review are transactions or conditional updates that lock or re-check state, so double approvals and repeated decisions fail safely. |
| Input validation | Zod at every boundary: form data, route params and third-party responses. Errors are user-safe. |
| Uploads | JPEG and PNG only, under 5 MB, verified by magic bytes on the server **before** anything is sent to Cloudinary. `next/image` can load only from this project's Cloudinary upload path and doesn't follow redirects. |
| Secrets | Environment variables only, server-only modules, no `NEXT_PUBLIC_` secrets. Test config loads only `TEST_DATABASE_URL`, from `.env.test`. |
| Rendering | User content is rendered as plain text. There is no `dangerouslySetInnerHTML`. |
| Database | Prisma's query API, with one documented exception: row locks for availability and loan requests (`src/server/dal/availability.ts`, `src/server/dal/loan-requests.ts`) use parameterized `Prisma.sql` templates, where every value is a bind parameter. No `$queryRawUnsafe` or `$executeRawUnsafe`. |

**Security definition of done.** A change is done only when lint, type check, build and tests pass with real output reported, and the PR security checklist is complete: server-side authentication and authorization on every new action or route, community scoping inside queries, Zod validation, user-safe errors, no secrets or `.env*` changes, no unapproved dependencies or `next.config.ts` changes, and tests for unauthenticated, cross-user and cross-community access.

Full requirements, OWASP Top 10 mapping and the PR security checklist: [`docs/security.md`](docs/security.md).

## Claude Code development workflow

Claude Code wrote most of the code and tests. The humans set requirements, made decisions, reviewed every change, and performed **every** Git and GitHub action.

### Ground rules

- **Project memory.** [`CLAUDE.md`](CLAUDE.md) imports the PRD, architecture, testing and security docs, so every session starts with the same requirements and the same boundaries: what's planned versus implemented, read the bundled Next.js 16 docs before using a framework API, never read `.env*` files.
- **Human-controlled Git.** Claude Code may run read-only commands such as `git status`, `git diff` and `git log`. Every `add`, `commit`, `push`, merge, branch and PR action is done by a person. [`.claude/settings.json`](.claude/settings.json) enforces this with deny rules, together with blocks on reading secrets and key files.
- **Approval gates.** Dependency installs, migrations, `next.config.ts` changes and destructive operations need explicit human approval.

### Explore → Plan → Implement → Commit, with TDD

Designated stories are built red-green-refactor. Claude writes failing tests from the issue's acceptance criteria and confirms they fail for the expected reason, then writes the minimum code to pass, then refactors. **It stops at each checkpoint** with the command, real output and changed files, and a human commits before it continues. The RED and GREEN commits stay visible in each PR's history.

### Custom skills (`.claude/skills/`, on `main`)

| Skill | Purpose |
| --- | --- |
| `/add-feature <issue>` | Runs one issue end to end with strict TDD, stopping at RED, GREEN and REFACTOR for the human to commit |
| `/review-pr <pr>` | An independent reviewer pass structured by the C.L.E.A.R. framework, with an AI-disclosure check. Produces a paste-ready review and never posts |
| `/security-audit [scope]` | A read-only static audit against `docs/security.md` and the OWASP Top 10 |
| `/debug-ci <run-id>` | Diagnoses a failed GitHub Actions run from its logs and proposes the smallest fix without applying it |

Each skill has a documented iteration history: v1 files under each skill's `history/` folder, and a `CHANGELOG.md` per skill. The run logs are in [`logs/`](logs/).

### Project-level hooks (merged in [PR #68](https://github.com/aarushikaushikk/BorrowLoop/pull/68))

Configured in [`.claude/settings.json`](.claude/settings.json), scripts in [`.claude/hooks/`](.claude/hooks/):

| Hook | Script | Does |
| --- | --- | --- |
| PreToolUse | [`protect-files.mjs`](.claude/hooks/protect-files.mjs) | Refuses edits to `.env*`, `prisma/migrations/` and lock files |
| PostToolUse | [`format-and-lint.mjs`](.claude/hooks/format-and-lint.mjs) | Runs Prettier and ESLint on the edited file |
| Stop | [`run-tests.mjs`](.claude/hooks/run-tests.mjs) | Runs the unit tests and reports failures without blocking |

An independent C.L.E.A.R. review of this PR is in [`pr-reviews/pr-68-20261212-1637.md`](pr-reviews/pr-68-20261212-1637.md).

### Custom sub-agents (merged in [PR #64](https://github.com/aarushikaushikk/BorrowLoop/pull/64))

- **security-reviewer** ([definition](.claude/agents/security-reviewer.md)): a read-only OWASP-based review agent.
- **test-writer** ([definition](.claude/agents/test-writer.md)): writes and reviews tests only. A standalone `PreToolUse` guard ([`test-writer-guard.mjs`](.claude/agents/hooks/test-writer-guard.mjs)) rejects writes outside authorized test files.

Actual invocations, recorded in [`logs/sub-agents/`](logs/sub-agents/):

| Evidence | What was run |
| --- | --- |
| [`security-reviewer-evidence.md`](logs/sub-agents/security-reviewer-evidence.md) | `security-reviewer` on the in-app notification system (#57 / PR #62) |
| [`test-writer-evidence.md`](logs/sub-agents/test-writer-evidence.md) | `test-writer` independent review of the US-6 lifecycle tests |
| [`us9-loan-chat-evidence.md`](logs/sub-agents/us9-loan-chat-evidence.md) | US-9 loan chat (#22): `test-writer` before implementation, plus the AI disclosure |

**US-8 evidence** is on [PR #71](https://github.com/aarushikaushikk/BorrowLoop/pull/71) and isn't on `main` yet, so it isn't linked as a repository path.

### Independent C.L.E.A.R. PR reviews

A separate Claude session reviews a PR with the `/review-pr` skill, and a human decides whether to post it. Reviews on the repository:

- PR #47 and #59, with the v1 vs. v2 comparison: [`logs/review-pr/`](logs/review-pr/) ([`review-pr-evidence.md`](logs/review-pr/review-pr-evidence.md))
- PR #63: [`pr-reviews/pr-63-20261211-0050.md`](pr-reviews/pr-63-20261211-0050.md)
- PR #68: [`pr-reviews/pr-68-20261212-1637.md`](pr-reviews/pr-68-20261212-1637.md)

### MCP servers

| Server | Used for | Evidence |
| --- | --- | --- |
| Playwright MCP (project-scoped, [`.mcp.json`](.mcp.json)) | Driving a real browser against the **local** dev server to check acceptance criteria | [`docs/mcp/playwright-mcp.md`](docs/mcp/playwright-mcp.md), [`docs/mcp/demo-us2-run.md`](docs/mcp/demo-us2-run.md) |
| GitHub MCP (read-only) | Reading PRs, issues, diffs and CI results for reviews | [`logs/github-mcp/`](logs/github-mcp/) |
| PostgreSQL MCP | Verifying database state during development | [`logs/postgresql-mcp/`](logs/postgresql-mcp/) |

### Evidence from HW4 and HW5

| Evidence | Location |
| --- | --- |
| Index of annotated session logs | [`logs/evidence-index.md`](logs/evidence-index.md) |
| Project setup: `/init`, `CLAUDE.md`, docs, permissions, CI | [`logs/claude-setup.md`](logs/claude-setup.md) |
| US-1 session: Explore, Plan, Implement, Commit | [`logs/us-01.md`](logs/us-01.md) |
| Database and Cloudinary setup (task #1) | [`logs/task-1.md`](logs/task-1.md) |
| US-2 original and redesign sessions | [`logs/us-02.md`](logs/us-02.md), [`logs/us-02-update/`](logs/us-02-update/) |
| Skill runs: add-feature, review-pr, security-audit, debug-ci | [`logs/add-feature/`](logs/add-feature/), [`logs/review-pr/`](logs/review-pr/), [`logs/security-audit/`](logs/security-audit/), [`logs/debug-ci/`](logs/debug-ci/) |
| Playwright MCP run with screenshots | [`logs/playwright-mcp/`](logs/playwright-mcp/), [`docs/mcp/screenshots/`](docs/mcp/screenshots/) |
| GitHub MCP and PostgreSQL MCP demonstrations | [`logs/github-mcp/github-mcp-evidence.md`](logs/github-mcp/github-mcp-evidence.md), [`logs/postgresql-mcp/postgresql-mcp-evidence.md`](logs/postgresql-mcp/postgresql-mcp-evidence.md) |
| Custom sub-agent invocations, including US-9 | [`logs/sub-agents/`](logs/sub-agents/) |

### AI disclosure

Claude Code wrote most of the code, tests and documentation, including this README. Humans reviewed every change and made every Git and GitHub action (commit, push, merge, PR). AI use is disclosed in each pull request, and the `/review-pr` skill checks for that disclosure. The running app makes no AI calls.

## Repository layout

```
src/
  app/                    routes: pages, layouts, Server Actions, route handlers
    (auth)/sign-in/       Google sign-in
    (app)/communities/    browse and join communities
    (app)/c/[communityId]/  community pages: listings, items, new listing,
                            my listings, loan requests, admin review queue
    (app)/notifications/  in-app notifications
    api/auth/             Auth.js route handler
  server/                 server-only code
    auth/                 session, guards, community access
    dal/                  scoped data access (Prisma)
    domain/               pure rules: booking overlap, access decisions
    images/               upload validation
    notifications/        Notifier
  lib/                    Zod schemas, date helpers, Cloudinary and Prisma clients
  proxy.ts                request gate
prisma/                   schema, migrations, seed, database test suites
docs/                     PRD, architecture, testing, security, designs, MCP guides
logs/                     annotated Claude Code session evidence
.claude/                  project settings, hooks, custom skills and sub-agents
pr-reviews/               independent C.L.E.A.R. PR reviews
vercel.json               Vercel cron for loan reminders
.github/workflows/        CI (the full pipeline is in PR #67)
```

## Documentation

| Document | Contents |
| --- | --- |
| [`docs/PRD.md`](docs/PRD.md) | User stories, acceptance criteria, sprint plan |
| [`docs/architecture.md`](docs/architecture.md) | Data model, guards, booking rules, decision log (§12) |
| [`docs/testing.md`](docs/testing.md) | Test strategy, TDD checkpoints, CI plan |
| [`docs/security.md`](docs/security.md) | Security requirements and PR checklist |
| [`docs/design/US2DESIGN.md`](docs/design/US2DESIGN.md) | Manual listing and admin review design |
| [`docs/superpowers/specs/2026-12-08-notifications-design.md`](docs/superpowers/specs/2026-12-08-notifications-design.md) | In-app notifications design |

## Final deliverable links

| Deliverable | Link |
| --- | --- |
| Repository | <https://github.com/aarushikaushikk/BorrowLoop> |
| Live production application | <https://borrowloop-blond.vercel.app> |
| Technical blog post | _Placeholder: link to be added_ |
| Demonstration video | _Placeholder: link to be added_ |
| Reflections and showcase form | _Placeholder: links to be added_ |

## Contributors

| | Areas |
| --- | --- |
| **Pranav Sirnapalli** ([@pranav-sirnapalli](https://github.com/pranav-sirnapalli)) | Claude Code setup and project instructions, GitHub Actions CI/CD and security gates, US-1 authentication and community membership, US-3 availability, US-5 loan requests, US-6 loan lifecycle, `/add-feature`, `/security-audit` and `/debug-ci` skills, custom sub-agents, GitHub and PostgreSQL MCP |
| **Aarushi Kaushik** ([@aarushikaushikk](https://github.com/aarushikaushikk)) | PostgreSQL and Prisma schema, Cloudinary, task board, US-2 listings and admin review, in-app notifications, `/review-pr` skill, Playwright MCP |

Built for an AI Coding course project, with Claude Code as the coding assistant. AI use is disclosed in each pull request.
