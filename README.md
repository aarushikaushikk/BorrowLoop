# BorrowLoop

**A free community lending platform for university students and neighbors.** Members lend each other tools, textbooks, cameras and small appliances for a few days instead of everyone buying their own.

BorrowLoop is the AI Coding Project 3 application by Pranav Sirnapalli and Aarushi Kaushik. It was built with [Claude Code](https://claude.com/claude-code) using a human-controlled, test-driven workflow.

> **Live demo:** _Not deployed yet._ The Vercel deployment stage is implemented in [PR #67](https://github.com/aarushikaushikk/BorrowLoop/pull/67), but it hasn't been merged or verified with a live deployment. The URL will be added here once the app is deployed and checked.

---

## Contents

- [The problem](#the-problem)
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
- [Contributors](#contributors)

---

## The problem

Most households own a drill that gets used a few minutes a year. Students buy a textbook for one semester and a camera for one trip. Lending between neighbors already happens, but it relies on group chats where nobody knows what's available, when it's free, or whether the borrower is trustworthy.

BorrowLoop gives a community (a dorm, a campus or a neighborhood) a shared, private catalog:

- **Listings are visible only to members** of the same community.
- **Availability is enforced:** lenders block dates, and approved loans reserve them, so double bookings are rejected on the server.
- **Every new listing is reviewed** by a community admin before other members can see it.
- **Loans are free.** v1 has no payments, deposits or fees. Hand-offs happen in person.

## Project status

_Snapshot: pull request statuses checked on 2026-12-11._

The required stories are spread across three sprints (Nov 19 to Dec 15, 2026). The table separates what is **merged into `main`** from what is **open for review** and what is **not started**. Nothing in the "Open" rows is available on `main` until its pull request is reviewed and merged.

| Story / task | Status | Where |
| --- | --- | --- |
| US-1: Google sign-in and community membership | ✅ Merged | [#37](https://github.com/aarushikaushikk/BorrowLoop/pull/37) |
| US-2: Photo listing with admin review | ✅ Merged | [#39](https://github.com/aarushikaushikk/BorrowLoop/pull/39), [#59](https://github.com/aarushikaushikk/BorrowLoop/pull/59) |
| US-2 / #57: In-app notifications for listing review | ✅ Merged | [#62](https://github.com/aarushikaushikk/BorrowLoop/pull/62) |
| US-3: Lender-blocked availability | ✅ Merged | [#44](https://github.com/aarushikaushikk/BorrowLoop/pull/44) |
| US-5: Request and approve or decline a loan | ✅ Merged | [#47](https://github.com/aarushikaushikk/BorrowLoop/pull/47) |
| US-5 / #11: Notify the borrower when a request is declined | 🔄 Open | [#65](https://github.com/aarushikaushikk/BorrowLoop/pull/65) |
| US-6 / #12: Loan lifecycle (pickup, return, cancel), reminders, overdue | 🔄 Open | [#66](https://github.com/aarushikaushikk/BorrowLoop/pull/66) |
| #58: Availability on listings awaiting review | 🔄 Open | [#63](https://github.com/aarushikaushikk/BorrowLoop/pull/63) |
| #25: Custom Claude Code sub-agents | 🔄 Open | [#64](https://github.com/aarushikaushikk/BorrowLoop/pull/64) |
| #27: Full CI/CD pipeline and security gates (all eight stages implemented, not yet verified live) | 🔄 Open (draft) | [#67](https://github.com/aarushikaushikk/BorrowLoop/pull/67) |
| #28: Full E2E user journey and coverage threshold | ⏳ Not started | — |
| US-4: Natural-language search and open requests | ⏸ Not started. Needs a team decision since the Claude API was removed (D18) | — |
| US-7: Ratings · US-8: Moderation of reported listings · US-9: Loan chat | ⏳ Not started | — |
| US-10: Private pickup map (optional) · Borrow Match agent (optional) | ⏳ Not started | — |
| #29: README, blog post, video, reflections, showcase form | 🔄 In progress (this README) | — |

**Integration note:** #65 and #66 both extend the notification schema, data layer and UI, and both add migrations. Whichever merges second has to keep both notification types, relations and indexes. Their database suites have not been run yet.

## Roles and features

One account can be both **lender** and **borrower**. The role depends on the action. **Community admin** is a per-community role stored on the membership.

| Role | What they can do on `main` today |
| --- | --- |
| **Any signed-in user** | Sign in with Google (any domain), browse open communities and join one as a member, and read their own notifications. |
| **Lender** | Upload a JPEG or PNG under 5 MB, fill in title, category, condition and description, submit the listing for review, follow it on **My listings** (awaiting review, live, or rejected with reason and note), block and unblock dates, and approve or decline loan requests. |
| **Borrower** | See the community's approved listings and their unavailable dates, and request an item for a date range that doesn't overlap blocked dates or approved loans. Borrowers can't request their own items. |
| **Community admin** | Review the queue of new listings (oldest first, marked when waiting over 24 hours), and approve or reject with a fixed reason. Decisions are final and recorded. Admins are notified of new submissions, and lenders are notified of the decision. |

Open in [#66](https://github.com/aarushikaushikk/BorrowLoop/pull/66), not yet on `main`: a **My loans** page, lender-confirmed pickup and return, borrower cancellation, a computed overdue indicator, and daily due-tomorrow reminders triggered by a protected scheduler endpoint.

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
| Database | PostgreSQL with Prisma ORM 7 (`@prisma/adapter-pg`) |
| Images | Cloudinary |
| Validation | Zod 4 |
| Testing | Vitest 5, Testing Library, `@vitest/coverage-v8` |
| Tooling | ESLint 9 (`eslint-config-next`), GitHub Actions |
| Hosting (planned) | Vercel |

## System architecture

```mermaid
flowchart LR
    subgraph Client["Browser"]
        UI["Server-rendered pages<br/>+ small Client Components"]
    end

    subgraph Vercel["Next.js 16 app"]
        Proxy["proxy.ts<br/>session-cookie redirect<br/>community 403 / 404 gate"]

        subgraph Entry["Entry points"]
            Pages["Server Components<br/>(inside Suspense)"]
            Actions["Server Actions<br/>(forms and mutations)"]
            Routes["Route handlers<br/>/api/auth/*"]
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
    DB[("PostgreSQL<br/>Prisma ORM")]
    Cloudinary["Cloudinary<br/>item photos"]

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

**End-to-end:** [PR #67](https://github.com/aarushikaushikk/BorrowLoop/pull/67) adds Playwright with three auth-gate smoke tests, which passed locally. They haven't yet passed in CI on `main`. The full user journey and the **70% coverage threshold** belong to [#28](https://github.com/aarushikaushikk/BorrowLoop/issues/28). This README doesn't quote coverage numbers that haven't come from a recorded run.

Strategy and TDD checkpoints: [`docs/testing.md`](docs/testing.md).

## CI/CD

**On `main` today** ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)), on every pull request to `main` and every push to `main`:

1. `npm ci`
2. `npm run lint`
3. `npx next typegen` (generates the route types that a fresh checkout lacks)
4. `npx tsc --noEmit`
5. `npm run build`

The workflow has read-only repository permissions, doesn't persist checkout credentials, and cancels superseded runs.

**Implemented in [PR #67](https://github.com/aarushikaushikk/BorrowLoop/pull/67) (draft, not merged):** eight stages.

1. Lint, formatting, type-check, unit tests and build
2. Database integration tests against a disposable PostgreSQL container
3. Playwright E2E
4. `npm audit`
5. Gitleaks secret scan
6. CodeQL
7. Automated Claude PR review
8. Vercel preview deployment

Implementing a stage isn't the same as verifying it. The stages haven't all passed in CI on `main` yet, and the Vercel stage needs repository secrets and a live deployment before it counts as working.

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

Each skill has a v1 and a v2 with a changelog. The run logs are in [`logs/`](logs/).

### Custom sub-agents (open in [PR #64](https://github.com/aarushikaushikk/BorrowLoop/pull/64))

- **security-reviewer:** a read-only OWASP-based review agent.
- **test-writer:** writes and reviews tests only. A `PreToolUse` hook rejects writes to production files.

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
.claude/                  project settings and custom skills
.github/workflows/        CI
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

## Contributors

| | Areas |
| --- | --- |
| **Pranav Sirnapalli** ([@pranav-sirnapalli](https://github.com/pranav-sirnapalli)) | Claude Code setup and project instructions, GitHub Actions CI/CD and security gates, US-1 authentication and community membership, US-3 availability, US-5 loan requests, US-6 loan lifecycle, `/add-feature`, `/security-audit` and `/debug-ci` skills, custom sub-agents, GitHub and PostgreSQL MCP |
| **Aarushi Kaushik** ([@aarushikaushikk](https://github.com/aarushikaushikk)) | PostgreSQL and Prisma schema, Cloudinary, task board, US-2 listings and admin review, in-app notifications, `/review-pr` skill, Playwright MCP |

Built for an AI Coding course project, with Claude Code as the coding assistant. AI use is disclosed in each pull request.
