# BorrowLoop: Testing Strategy

> **Status (2026-11-20): no test infrastructure exists yet.** There's no test runner, no test database, no coverage tooling, and no CI. `package.json` has no `test` script. Everything below is the **planned** strategy. Don't install test dependencies until a human asks you to.
>
> **Never claim tests passed unless they actually ran.** Report the real command and output, including failures. If tests couldn't be run, say so.

Related documents: `docs/PRD.md`, `docs/architecture.md`, `docs/security.md`, `CLAUDE.md`.

---

## 1. Tooling (planned)

| Layer | Tool | Scope | Next.js guide |
| --- | --- | --- | --- |
| Unit | Vitest | Pure domain logic, Zod schemas, AI output parsers, guards | `node_modules/next/dist/docs/01-app/02-guides/testing/vitest.md` |
| Component | Vitest + Testing Library | Client Components and **synchronous** Server Components | same |
| Integration | Vitest + test PostgreSQL | Server Actions, data access functions, and guards against a real database | — |
| End-to-end | Playwright | Full user flows, including **async Server Components** | `node_modules/next/dist/docs/01-app/02-guides/testing/playwright.md` |
| Coverage | Vitest coverage (provider TBD) | **≥ 70%** target | — |

> From the bundled Next.js docs: Vitest **doesn't support async Server Components**. Test those through E2E tests, and keep their logic in plain functions that unit tests can cover.

## 2. Test pyramid and priorities

These priorities come from the confirmed acceptance criteria in `docs/PRD.md`. Specific techniques (for example, not-found responses for other communities' data, or plain-text rendering) test **proposed** details. Update them if the team decides otherwise.

Highest priority first. These map to the biggest risks in `docs/security.md`.

1. **Authorization and authentication on the server**
   - Unauthenticated calls to every Server Action and route handler are rejected.
   - Cross-user: user B can't read, modify, approve, cancel, or rate user A's items or loans.
   - Cross-community: a member of community X gets not-found for items, loans, open requests, and reports in community Y, including through search and AI results.
   - Non-admins get 403 on admin pages and actions (US-1, US-8).
   - Client-supplied `communityId`, `ownerId`, `borrowerId`, `role`, etc. are ignored or rejected.
2. **Input validation (Zod)**: every schema has valid, boundary, and invalid cases. For example, message length 0 / 1 / 1,000 / 1,001 after trimming, and file size just under and at or over 5 MB.
3. **Date overlap**: same day, adjacent days (inclusive boundaries), containment, partial overlap, zero-length ranges, start > end, past dates.
4. **Loan state transitions**: every allowed transition by the correct actor, every disallowed transition, wrong-actor attempts, transitions from terminal states, concurrent approvals of overlapping requests.
5. **Message access**: only participants can read or post. Closed loans are read-only. Unread counts are correct.
6. **Listing review queue (US-2)**, with the database suites run against a real Postgres:
   - Non-admins and admins of other communities can't list or decide (empty queue, not found), and the listing is unchanged. So is an admin demoted after loading the queue.
   - An admin may approve their own listing; it's recorded with `reviewedById = ownerId`.
   - Approve sets `PUBLISHED`; reject sets `ARCHIVED` with the reason and note; a second decision fails and the first stays.
   - The queue is oldest first, and only `PENDING_REVIEW` listings appear, including older ones held with `flagReason = "SAFETY_CHECK_FAILED"`.
   - "Waiting over 24h": exactly 24h00m is not over, and 24h plus 1 ms is (fake timers).
   - Rejection notes: a whitespace-only note with reason "Other" fails as "note required"; 500 characters after trimming pass and 501 fail.
   - "My listings" shows only the user's own listings in that community, never drafts, with a rejection's reason and note.
7. **Upload validation**: wrong MIME, spoofed extension, mismatched magic bytes, oversized, empty, and corrupt files are rejected **without uploading to Cloudinary** (assert that the mock wasn't called).
8. **Ratings**: only participants, only after `RETURNED`, once per loan, trust score hidden below three ratings.
9. **Private pickup location** (if US-10 is built): never present in responses for non-participants or in search or listing payloads.
10. **Open-request notifications (US-4)**:
    - Creating an open request notifies lenders in the requester's community.
    - No member of any other community receives the notification.
    - Non-members and suspended or removed members aren't recipients.
    - The notification content excludes the requester's email and any location.
    - Delivery is in-app (`docs/architecture.md` D16, decided 2026-12-08). Unit tests inject a mocked `Notifier` and assert on the recipient list and content. `prisma/notifications.test.ts` shows the pattern for the real-database cases.
11. **Reminders and overdue (US-6)**: reminders are triggered for loans nearing their due date, and the overdue indicator appears only for `PickedUp` loans past their end date. Use fake timers.
12. **Listing review notifications (#57)**:
    - Submitting notifies every admin of that community except the lender. Members, and admins of other communities, get nothing.
    - Approve and reject notify the owner from the item row.
    - A second decision notifies nobody.
    - A failing notifier rolls back the submission or decision.
    - Readers see, count and mark only their own notifications, in communities they still belong to.
    - Marking read stops at the given time.

## 3. Mocking rules

- Unit and integration tests mock Cloudinary. Only an explicitly separate, manually triggered suite (⚠ needs team decision on whether it exists at all) may hit real external APIs, and it never runs in CI by default.
- Don't mock the authorization guards in authorization tests. Test the real guard against real database rows.
- Freeze time (fake timers) for overdue, reminder, and date tests.

## 4. Database integration tests

- Use a **dedicated test PostgreSQL database**, never a shared dev or production database. The connection string comes from a test-only environment variable. Claude Code must not read or edit `.env*` files without explicit authorization.
- Apply the schema to the test database through Prisma migrations. **Creating or running migrations, even against the test database, needs explicit human approval**, with one standing exception below.
- **Standing rule: disposable CI database (approved by Pranav, 2026-12-11, #27).** The `integration-tests` job in `ci.yml` may run `prisma migrate deploy` against its own PostgreSQL service container, and nothing else:
  - The container is created for the job and destroyed with the runner. Its CI-only credentials (`borrowloop_ci`, database `borrowloop_test`) are written in the workflow, grant access to nothing else and aren't secrets.
  - A guard step fails the job unless both `DATABASE_URL` and `TEST_DATABASE_URL` point at that container on `localhost`. No repository secret or shared, dev or production database URL is ever given to the job.
  - The job only applies committed migrations (`migrate deploy`). Creating migrations (`migrate dev`), resets and every other database keep the human-approval rule.
- Isolate tests: each suite tags its rows with a random per-run prefix and cleans up only its own rows, so suites can share one database and run in parallel. Never truncate shared tables.
- Use factories that create `User` → `Community` → `Membership` → `Item` → `Loan` graphs, so cross-user and cross-community scenarios are cheap to write.
- Concurrency tests (overlapping approvals) run against a real Postgres. They can't be simulated with mocks.

## 5. End-to-end tests (Playwright)

- Cover the critical flows: sign in → join community → create listing from photo (AI mocked at the server) → block dates → search → request → approve → pickup → return → rate. Plus chat between two participants, and an admin moderation flow.
- **Google OAuth can't be automated reliably.** ⚠ Needs team decision (D14 in `docs/architecture.md`). One option is a test-only credentials or session-seeding path that's **only enabled when an explicit test flag is set and is impossible to enable in production**. Whatever is chosen must be reviewed against `docs/security.md`.
- E2E runs against `npm run build && npm run start` (production mode) with the test database.
- **Infrastructure (#27, 2026-12-11):** `@playwright/test` 1.66.0, `playwright.config.ts`, specs in `e2e/`, `npm run test:e2e`.
  - **CI:** the `e2e` job runs them with bundled Chromium against a disposable PostgreSQL container, with migrations applied (§4). `AUTH_SECRET` is generated per run, and the Google client values are placeholders. The HTML report and traces are uploaded as an artifact when the job fails. The job fails if no test ran, or any test was skipped, flaky or failed.
  - **Locally:** the config uses installed Google Chrome, so there's no browser download. Run `npm run build` first. Use test-only environment variables, not real credentials (`docs/deployment.md`).
  - **Ownership:** `e2e/auth-gate.spec.ts` covers only the sign-in gate (US-1 AC2): redirect with return path, forged session cookie, off-site `callbackUrl`. The full user flow and its authentication strategy (D14) belong to #28.

## 6. TDD workflow (red, green, refactor)

TDD applies to **designated stories**, marked on the GitHub Issue. Proposed candidates, ⚠ to be confirmed by the team: US-1 (authorization), US-3/US-5 (overlap and request rules), US-6 (state machine), US-7 (rating rules), US-9 (message access and validation).

1. **Red**: write failing tests derived from the issue's acceptance criteria. Run them. Confirm they fail **for the expected reason** (an assertion or missing behavior), **not** because of a syntax, import, or configuration error.
2. **Green**: implement the **minimum** code to pass. Run the tests again.
3. **Refactor**: clean up without changing behavior. Run the tests again and keep them green.

### Checkpoint reports

At **each** checkpoint, Claude Code **stops** and reports:

```
Checkpoint: RED | GREEN | REFACTOR
Issue: #<number> <title>
Command: <exact command run>
Result: <N passed / M failed>, with relevant output excerpt (actual, not paraphrased)
Why it fails (RED only): <expected reason>
Files changed:
  - path/to/file.ts (new | modified)
Suggested commit message: <type>: <summary>
```

Then it waits for the human to commit before continuing.

## 7. Human-controlled Git workflow

| Claude Code does | The human does |
| --- | --- |
| Writes and edits tests and code in authorized files | **All** Git mutations: `add`, `commit`, `push`, `pull`, `merge`, `rebase`, `reset`, `stash`, `checkout`/`switch`, branching, tagging |
| Runs tests, lint, type-check, and build | Opens, reviews, and merges pull requests |
| Uses read-only Git (`status`, `diff`, `log`, `show`, `blame`) to report changes | Decides when each checkpoint gets committed |
| Stops at red, green, and refactor checkpoints with evidence | Approves migrations, dependency installs, and destructive operations |

Claude Code never runs a Git command that changes the index, history, refs, branches, remotes, or pull requests.

## 8. Commands

| Command | Purpose |
| --- | --- |
| `npm run lint` | ESLint |
| `npm run format` / `npm run format:check` | Prettier write / check (config `.prettierrc.json`; Markdown, migrations and logs are ignored) |
| `npm audit` | Dependency advisories. CI fails on any severity |
| `npx tsc --noEmit` | Type check (run `npx next typegen` first on a fresh checkout) |
| `npm run build` | Production build (also type-checks) |
| `npm test` | Vitest "unit" project (`src/**`). Never touches a database |
| `npm run test:db` | Vitest "db" project (`prisma/**` and listed `src/` suites) against the test database. Run locally by a human, and in CI against a disposable container (§4) |
| `npm run test:coverage` | Both projects, with coverage |
| `npm run test:e2e` | Playwright E2E against the production build (§5). Run `npm run build` first |

## 9. CI (GitHub Actions)

> **Owner: Pranav** (#27). Updated 2026-12-11. Security gates are listed in `docs/security.md` §15.

On every pull request to `main` and every push to `main`:

| Workflow | Steps | Status |
| --- | --- | --- |
| `ci.yml` job `checks` | `npm ci` → lint → Prettier on the PR's changed files → `next typegen` → `tsc --noEmit` → `npm test` (unit) → build | Added (#27) |
| `ci.yml` job `integration-tests` | PostgreSQL 17 service container → health check and `pg_isready` → guard (disposable URL only) → `prisma migrate deploy` → `npm run test:db` → fail if any test was skipped | Added (#27) |
| `ci.yml` job `e2e` | PostgreSQL 17 container → guard → `prisma migrate deploy` → build → Playwright Chromium → `npm run test:e2e` → fail on skipped or flaky → report and traces uploaded on failure | Added (#27) |
| `ci.yml` jobs `deploy-preview`, `deploy-production` | After all five jobs above pass: Vercel CLI preview (PRs) or production (pushes to `main`). Fail if not configured | Added (#27). Needs Vercel setup (`docs/deployment.md`) |
| `claude-review.yml` | C.L.E.A.R. review comment by `claude-code-action`. Fails if not configured or from a fork | Added (#27). Needs the Claude GitHub App and a secret (`docs/deployment.md`) |
| `ci.yml` jobs `dependency-audit`, `secret-scan` | `npm audit`; Gitleaks over the full history (redacted) | Added (#27) |
| `codeql.yml` | CodeQL `javascript-typescript`, `security-extended` queries (also weekly) | Added (#27) |
| Planned (#28) | Coverage **failing below 70%**, the full E2E flow (⚠ depends on the D14 auth strategy) | — |

**Prettier baseline (pending).** About 69 existing files under `src/` and `prisma/` don't match Prettier yet. Reformatting them now would conflict with open PRs #63, #65 and #66, so CI checks only the files a PR changes. Once those PRs merge: run `npm run format` in one commit with no other changes, then replace the CI step with `npm run format:check`.

**Database suites can't pass by skipping.** Each suite skips itself when `TEST_DATABASE_URL` is unset. In CI the variable is always set, and a final step reads Vitest's JSON report and fails the job if no tests ran or any test was skipped, todo or failed.

CI rules:
- **Lockfile changes use npm 11.19.1 or later** (CI's version with Node 24). Older npm (for example 11.6) prunes optional wasm32 entries such as `@emnapi/core` that newer npm requires, and `npm ci` then fails in every job. Check with `npm --version`; upgrade with `npm install -g npm@11.19.1`, or regenerate once with `npx npm@11.19.1 install --package-lock-only`.
- No real Cloudinary calls. The SDK is mocked, and no production secrets are configured for test jobs.
- Secrets, if any are ever needed, come from GitHub encrypted secrets, are never printed, and are never available to workflows triggered from forks.
- Playwright reports and traces are uploaded as artifacts on failure (7-day retention). They come from test-only settings and contain no real credentials.

## 10. Definition of done (testing)

- [ ] Acceptance criteria from the issue are covered by tests
- [ ] Authorization tests cover the unauthenticated, cross-user, and cross-community cases for every new action or route
- [ ] New Zod schemas have valid, boundary, and invalid tests
- [ ] Cloudinary is mocked. No real API calls in tests
- [ ] Coverage stays at or above 70% once tooling exists
- [ ] Lint, type check, and build pass, with **actual output reported**

### Security acceptance criteria (every PR)

- [ ] The `docs/security.md` §14 checklist in the PR description is complete, with every unchecked item marked N/A and a reason
- [ ] Every new Server Action, route handler and protected page has tests for the unauthenticated, cross-user and cross-community cases (and non-admin 403 where relevant)
- [ ] Failure paths fail closed: tests show a failed guard, validation or dependency denies or rolls back (OWASP A10:2025)
- [ ] CI is green, including CodeQL, with no new high or critical alert. No gate was weakened, skipped or given a lowered threshold to pass
- [ ] No secrets, `.env*` files or PII in the diff, fixtures, logs or screenshots
- [ ] New dependencies, GitHub Actions, migrations and `next.config.ts` changes were approved by a human, with their security impact noted
- [ ] A separate session or human reviewed the PR using C.L.E.A.R. (`/review-pr`), and the PR has an AI disclosure
