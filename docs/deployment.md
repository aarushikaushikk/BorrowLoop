# BorrowLoop: CI/CD pipeline and deployment

Issue #27. Owner: Pranav. Updated 2026-12-11.

Related documents: `docs/testing.md` §4–§9 (test stages), `docs/security.md` §15 (security gates).

## 1. Pipeline stages

| # | Stage | Where | Runs on | Needs external setup |
| --- | --- | --- | --- | --- |
| 1 | Lint and Prettier (changed files) | `ci.yml` job `checks` | PRs to `main`, pushes to `main` | No |
| 2 | Type check | `ci.yml` job `checks` | same | No |
| 3 | Unit and integration tests | `ci.yml` jobs `checks`, `integration-tests` (disposable PostgreSQL) | same | No |
| 4 | Playwright E2E | `ci.yml` job `e2e` (disposable PostgreSQL, test-only settings) | same | No |
| 5 | `npm audit` | `ci.yml` job `dependency-audit` | same | No |
| 6 | AI PR review | `claude-review.yml` | PRs to `main` | **Yes** (§2) |
| 7 | Preview deployment | `ci.yml` job `deploy-preview` | PRs to `main` | **Yes** (§3) |
| 8 | Production deployment | `ci.yml` job `deploy-production` | pushes to `main` | **Yes** (§3) |

Also: Gitleaks (`secret-scan`) and CodeQL (`codeql.yml`). See `docs/security.md` §15.

**Deployments wait for every mandatory check.**
- Both deploy jobs `need` `checks`, `integration-tests`, `e2e`, `dependency-audit` and `secret-scan`.
- CodeQL and the AI review run in their own workflows, so `needs` can't reference them. Make them required status checks on `main` (§4), so nothing merges, and so nothing deploys to production, without them.

**Unconfigured stages fail; they never pass silently.**
- Without their secrets, the AI review and the deploy jobs fail with an error naming what's missing.
- Pull requests from forks get no secrets, so they fail those jobs too.

## 2. AI PR review: setup by a repository admin

1. **Install the Claude GitHub App** on `aarushikaushikk/BorrowLoop`: <https://github.com/apps/claude>, or run `/install-github-app` in Claude Code. Installing it needs repository admin.
2. **Add exactly one repository secret.** Go to Settings → Secrets and variables → Actions → New repository secret.
   - `CLAUDE_CODE_OAUTH_TOKEN`: uses a Claude Pro or Max subscription. Generate it with `claude setup-token`.
   - `ANTHROPIC_API_KEY`: a Claude Console API key, billed per use.
3. **Know the cost.** The review runs on every push to every PR to `main`, drafts included. Each run uses tokens, and a newer push cancels a running review.

**What it does.**
- Posts one comment using the C.L.E.A.R. template from `/review-pr`, and updates that comment on later pushes.
- Its tools are read-only plus `gh pr comment` and inline comments. It can't edit files, run other commands or browse the web.
- It never approves, requests changes or merges. A human reads the review and decides.

## 3. Vercel deployments: setup by the repository and Vercel owners

**Vercel project**
1. **Create or import the project** (Framework preset: Next.js).
2. **Turn off Git auto-deploys.** GitHub Actions deploys through the Vercel CLI, after the checks pass. If the project is connected to the repository, set Settings → Git → Ignored Build Step to `exit 0` (or disconnect the repository), so Vercel doesn't deploy a second time without checks.
3. **Get the IDs.** Run `npx vercel link` locally, then read `orgId` and `projectId` from `.vercel/project.json`. That file is gitignored; don't commit it.
4. **Create a token** at <https://vercel.com/account/tokens>, scoped to the project's team, with an expiry date.

**GitHub repository secrets:** `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`.

**Vercel environment variables.** Set these in the Vercel dashboard, never in the repository:

| Variable | Production | Preview |
| --- | --- | --- |
| `DATABASE_URL` | Production database | A **separate** non-production database, never production |
| `AUTH_SECRET` | Random 32 bytes | A different random value |
| `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` | Google OAuth client | Same client, or a test client |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Production values | Test values |
| `CRON_SECRET` (after PR #66 merges) | Random value | Random value |

**Google OAuth.** Add `https://<production-domain>/api/auth/callback/google` as an authorized redirect URI. Known limitation: preview URLs change on every deployment, so Google sign-in doesn't work on previews. Previews still build and serve public pages.

**Production migrations are never run by CI.** Before merging a PR that adds a migration, a human applies it to the production database with `npm run db:deploy`, run against the production `DATABASE_URL` with explicit approval (`docs/security.md` §12). The deploy jobs only build and deploy.

**Daily cron (US-6, PR #66).**
- PR #66 adds `vercel.json` with `crons: [{ path: "/api/cron/loan-reminders", schedule: "0 8 * * *" }]`. This branch adds no `vercel.json`, so there's nothing to conflict with.
- When resolving merges, keep #66's `vercel.json` exactly as it is. The CLI deployment reads it.
- Vercel runs crons only on **production** deployments, and the route checks `CRON_SECRET`.

## 4. GitHub settings: by a repository admin

- **Environments.** `preview` and `production` are created on the first deploy run. Optionally add required reviewers to `production` (Settings → Environments).
- **Branch protection on `main`.** Require a pull request, and require these status checks:
  - `Lint, format, type-check, unit tests, and build`
  - `Integration tests (PostgreSQL)`
  - `E2E tests (Playwright)`
  - `Dependency audit (npm audit)`
  - `Secret scan (Gitleaks)`
  - `Analyze (javascript-typescript)`
  - `AI PR review (C.L.E.A.R.)`
  - `Deploy preview (Vercel)`
