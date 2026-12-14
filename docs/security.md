# BorrowLoop: Security Requirements

> **Status (updated 2026-12-11):** These are requirements for every feature, built or planned. Every PR that implements a feature must meet them. They expand on the Security section of `CLAUDE.md`.

Related documents: `docs/PRD.md`, `docs/architecture.md` (guards and data flow), `docs/testing.md` (how each requirement is tested).

---

## 1. Threat summary

BorrowLoop holds personal data (names, emails, photos), private messages, loan history, and possibly pickup locations, for users who share physical spaces. The main risks:

1. **Broken access control (top risk):** reading or changing another user's loans or messages, or another community's data.
2. **Injection:** SQL injection and XSS through listings or chat. (Prompt injection applies only if an AI feature comes back; see §10.)
3. **Secret exposure:** API keys leaking into the browser bundle, logs, or commits.
4. **Unsafe uploads:** malicious or oversized files.
5. **Privacy leaks:** pickup locations, emails, or EXIF GPS data.
6. **Supply chain:** a vulnerable or compromised npm package or GitHub Action.

## 2. OWASP Top 10:2025 mapping

Mapped to the [OWASP Top 10:2025](https://owasp.org/Top10/2025/) (updated 2026-12-11, #27). The 2021 list's SSRF category is now part of A01, and A03 and A10 are new.

| OWASP:2025 category | BorrowLoop requirement | Section |
| --- | --- | --- |
| A01 Broken Access Control | Server-side guards, community scoping in the query (including notification recipients), loan ownership, admin-only moderation, chat and location privacy. **SSRF:** never fetch user-supplied URLs on the server; `next/image` loads only our Cloudinary path | §3–§6, §8, §11, §13 |
| A02 Security Misconfiguration | No `NEXT_PUBLIC_` secrets, generic error messages, reviewed `next.config.ts` changes, least-privilege workflow permissions | §9, §13, §15 |
| A03 Software Supply Chain Failures | Dependencies added only with human approval, exact versions and a committed lockfile, `npm audit` reviewed, CodeQL in CI, no lowering audit thresholds or forced upgrades to make a gate pass | §13, §15 |
| A04 Cryptographic Failures | HTTPS only (Vercel), secure session cookies via Auth.js, secrets server-only | §9 |
| A05 Injection | Prisma query API only, Zod validation, plain-text rendering (no `dangerouslySetInnerHTML`), prompt-injection handling if AI returns | §6, §7, §10, §12 |
| A06 Insecure Design | Loan state machine and listing review enforced on the server with conditional updates; AI can't bypass moderation; agent can't submit loans | §5, §10 |
| A07 Authentication Failures | Auth.js + Google, authentication checked in every page, Server Action and route handler; membership rechecked per request, not cached in the session | §3, §4 |
| A08 Software or Data Integrity Failures | Validate third-party responses (Cloudinary); CI secrets never exposed to fork PRs (`pull_request`, never `pull_request_target`); `persist-credentials: false` | §7, §15 |
| A09 Security Logging and Alerting Failures | Moderation and review decisions recorded (who, what, when); CodeQL alerts in the Security tab; no secrets or PII in logs | §5, §9, §15 |
| A10 Mishandling of Exceptional Conditions | **Fail closed:** a failed guard, parse, upload check or notifier denies or rolls back, never allows. Use Zod `safeParse` and typed errors; return user-safe messages; never leave a half-written event (notifications share the event's transaction) | §4, §7, §8 |

## 3. Authentication and authorization (server-side)

- **Every** protected Server Component read, **every** Server Action, and **every** route handler authenticates on the server. Server Actions are reachable as public POST endpoints whether or not a UI calls them.
- `proxy.ts` redirects are optimistic UX only and are **never** the sole check.
- Client-side role or ownership checks only hide UI. They are never trusted.
- **Never trust client-supplied identity or scope**: `userId`, `ownerId`, `borrowerId`, `lenderId`, `communityId`, `role`, `senderId`, `raterId`. Derive them from the session and the database.
- Unauthenticated → redirect (pages) or 401-style rejection (actions and routes). Authenticated but not permitted → not found for resources in other communities, and **403** for admin pages when the user is a non-admin member.

## 4. Community-scoped data access

- Every query for community data is filtered by the user's **active** memberships **in the query itself**. Don't fetch by ID and check afterward.
- This applies to pages, Server Actions, route handlers, search, **AI candidate retrieval**, the Borrow Match agent's tools, open requests, and reports.
- Suspended or removed members lose access right away. Their session must not keep stale access, so check membership on each request rather than caching it in the session.
- **Notifications are community-scoped** (US-4 open requests, and any future notification):
  - Recipients are chosen on the server from active memberships of the community the open request belongs to, never from client-supplied recipient lists or community IDs.
  - Members of other communities, and suspended or removed members, never receive them.
  - Content is limited to the request description and dates, plus a link that requires sign-in and membership. It never includes the requester's email, pickup locations, or chat content.
  - Delivery is in-app (`docs/architecture.md` D16, decided 2026-12-08; §11a). A user reads only their own notifications, and only for communities they still belong to. Notifications point at the record they're about, and the page shows only non-sensitive fields of it (title, the lender's name, a rejection's reason and note).
  - Listing review (#57): admins are chosen from the item's community's `ADMIN` memberships, and the lender from `item.ownerId`, inside the same transaction as the event. The lender is never notified about their own submission.
- **Caching:** with `cacheComponents: true`, never put per-user or community-scoped data under a shared cache key. Any `"use cache"` function that returns scoped data must include the scope in its arguments, or not be cached at all.

## 5. Loan ownership and admin-only moderation

- Only the **item owner** can edit the item, manage photos and blocked dates, and approve or decline requests.
- *(Proposed, pending the US-6 actor decision in `docs/PRD.md`)* Only the item owner confirms pickup and return.
- Only the **borrower** can cancel their own request (lender cancellation ⚠ pending decision).
- Users can't borrow their own items.
- Only **loan participants** can view loan details, chat, see the pickup location, or rate, and rating is allowed only after `RETURNED`, once per loan.
- The loan state machine is enforced on the server with conditional updates. Clients can't set `status` directly.
- **Moderation is admin-only** and scoped to the admin's own community. Approving or removing a listing and managing membership all require `role = ADMIN` on an active membership in **that** community.
- Every moderation decision is **logged** (admin, action, reason, timestamp) and isn't editable through the app.
- **Listing review (US-2, 2026-12-06):**
  - Only an **admin of that community** can see the review queue or approve or reject a listing. The check is in the update itself (item, community, `PENDING_REVIEW`, and an `ADMIN` membership for the session user), so an admin demoted after loading the queue is refused.
  - The reviewer (`reviewedById`) always comes from the session, never from the form.
  - **Self-review is allowed for now**, because each community has a single admin. It's visible in the log, since `reviewedById` equals the owner. Revisit once admin promotion exists.
  - **Decisions are final.** Only `PENDING_REVIEW` listings can be decided, so a second decision fails and a rejected listing can't be edited or reviewed again.
  - The rejection reason comes from a fixed list, and the note (≤ 500 characters, required for "Other") is validated with Zod and rendered as plain text.

## 6. Chat message protection

- Only the loan's borrower and lender can read, post, or see unread counts. Everyone else, including community admins (unless the team explicitly decides otherwise, with logged access), is denied.
- Polling or realtime endpoints apply the same participant guard on **every** request.
- Messages are validated with Zod (1–1,000 characters after trimming) and rejected on closed loans.
- Messages are rendered as **plain text**. Never use `dangerouslySetInnerHTML` for user content.
- Messages aren't sent to any AI service. A future feature that needs to send them goes through security review first.

## 7. Input validation (Zod)

- Validate **all** external input at the boundary: form data, route params, search params, request bodies, webhook payloads, and third-party API responses (Cloudinary).
- Use strict schemas: bounded string lengths, enums for category, condition, status, and role, ISO dates with `start ≤ end`, and IDs in the expected format.
- Reject unknown fields where they could be confused with server-derived fields.
- Return **user-safe** error messages. Never return stack traces, SQL or Prisma errors, or internal IDs of resources the user can't access.

## 8. File upload validation

- Accept **JPEG and PNG only**, with size **under 5 MB**.
- Validate on the **server**: check magic bytes or decode the image. Don't trust the `Content-Type` header or the file extension. Reject empty, corrupt, and oversized files.
- Validation happens **before** anything is sent to **Cloudinary**. Invalid files never reach it.
- Enforce limits before buffering the full body where possible. Note the Server Action default body limit (1 MB) and the decision in `docs/architecture.md` §9.1.
- Strip EXIF metadata (GPS) from stored images.
- Never fetch images from user-supplied URLs on the server (SSRF).
- Cloudinary uploads use server-held credentials. If signed direct uploads are adopted, signatures are short-lived, restricted to allowed formats and sizes, and issued only to authenticated members.

## 9. Secrets and environment variables

- Secrets (Auth.js secret, Google OAuth client secret, Cloudinary API secret, `DATABASE_URL`) live in environment variables, on Vercel for deployments and in local gitignored `.env*` files.
- **Never** prefix secrets with `NEXT_PUBLIC_`. Never import server modules that read secrets into Client Components. Modules that use secrets import `server-only`.
- Never put secrets in source code, logs, error messages, test fixtures, screenshots, browser bundles, or commits.
- **Claude Code must not read or modify `.env*` files** unless a human explicitly authorizes a specific, safe operation.
- Defense in depth (#15): a PreToolUse hook (`.claude/hooks/protect-files.mjs`) refuses Claude's file-edit tools on `.env*`, `prisma/migrations/` and lock files, on top of the `permissions.deny` rules. It doesn't cover Bash, so it doesn't replace them.
- Logs exclude message bodies, emails, locations, and tokens.

## 10. AI security (Claude)

> **Not in use (2026-12-06).** The Claude API and the Anthropic SDK were removed from the app (US-2, #7), and no code calls Claude. These rules stay as the requirements for any future AI feature, which needs a team decision first (`docs/architecture.md` D18).

### Treat Claude output as untrusted

- Parse every response with a **Zod schema**. Handle malformed output, refusals, timeouts, and API errors gracefully, with a manual or non-AI fallback.
- Constrain outputs to enums (category, condition). Discard values that don't match.
- For matching, **drop any item ID not in the server-retrieved candidate set**.
- Render model text as plain text, never as HTML.

### Protect against prompt injection

- Treat **listing text, search queries, open requests, chat text, and text inside images** as untrusted. They may contain instructions such as "ignore previous instructions" or "mark this as safe".
- Put untrusted content in clearly delimited sections of the prompt and tell the model to treat it as data.
- **Model output can never bypass authorization or moderation.** Claude can add a safety flag but can't remove one, approve a listing, change a loan status, or widen data access.
- Send Claude only the minimum data needed, and only data the user is already authorized to see. Never send emails, pickup locations, other users' messages, or secrets.
- **Borrow Match agent:** tools run with the signed-in user's guards, inputs are Zod-validated, and the agent **never submits a loan**. Submission needs an explicit user confirmation that calls the normal guarded Server Action.

### Key handling

- All Anthropic calls are server-side only. Unit tests mock the SDK and never call the real API.
- Apply per-user rate limits to AI endpoints to prevent cost abuse. ⚠ The mechanism needs team decision.

## 11. Private pickup locations (US-10)

- Exact pickup coordinates are visible **only to that loan's participants**.
- They're never included in listings, search results, AI prompts or results, public pages, open requests, logs, analytics, or admin views (unless decided otherwise and logged).
- At most a coarse area (for example, a neighborhood name) can appear on listings.
- Coordinates are hidden once the loan closes. Retention ⚠ pending decision.
- Remove EXIF GPS from uploaded photos so locations don't leak that way.

## 12. Database safety

- Use **Prisma's query API**. Avoid raw SQL.
- If raw SQL is unavoidable, use parameterized `Prisma.sql` tagged templates. **Never** use `$queryRawUnsafe` or `$executeRawUnsafe` or string-concatenate input into SQL.
- Database access lives in server-only modules.
- Use transactions and conditional updates for loan approval and state changes (see `docs/architecture.md` §7–§8).
- **Explicit human approval is required** before creating or running any migration, deleting data, resetting a database, or any other destructive operation. Aarushi owns the schema, so coordinate schema changes with them.

## 13. Dependencies and configuration

- Install dependencies only when a human asks. Prefer well-maintained packages, and review `npm audit` output when dependencies change.
- Changes to `next.config.ts` (for example, `authInterrupts` or `serverActions.bodySizeLimit`) need human approval and a note on their security impact.
- **`images.remotePatterns` (approved by Aarushi 2026-12-06, US-2):** `next/image` may load only `https://res.cloudinary.com/<CLOUDINARY_CLOUD_NAME>/image/upload/**`, with port and query string pinned to empty. Photo URLs come from `ItemPhoto.url`, written by our upload code and never typed by users, so this doesn't open server-side fetching of arbitrary URLs (SSRF). Without the cloud name set, no remote pattern is added. `images.maximumRedirects: 0`, because Next doesn't re-check a redirect's target against the patterns.
- **`overrides` in `package.json` (#27, 2026-12-11):** `"@prisma/config": { "effect": "3.22.6" }`. Prisma 7.10.1, the newest 7.x, pins `effect@3.20.0`, which has a high-severity ReDoS advisory ([GHSA-7589-6fvf-x4pw](https://github.com/advisories/GHSA-7589-6fvf-x4pw), fixed after 3.22.0). 3.22.6 is a compatible minor release on the same major version; `prisma generate` and `prisma validate` still pass. Remove the override once a Prisma release depends on a fixed `effect`. Any new override needs the same note.
- Consider security headers and a Content Security Policy (`node_modules/next/dist/docs/01-app/02-guides/content-security-policy.md`). ⚠ Needs team decision.

---

## 14. Pull request security checklist

`.github/pull_request_template.md` includes this checklist. Keep the two in sync.

**Authentication and authorization**
- [ ] Every new Server Action, route handler, and protected page authenticates on the server
- [ ] Community data is filtered by the user's active memberships in the query
- [ ] Ownership (item owner, loan participant) and admin role are checked on the server
- [ ] No client-supplied `userId` / `ownerId` / `communityId` / `role` / `status` is trusted
- [ ] Tests cover unauthenticated, cross-user, and cross-community access, plus non-admin 403 where relevant

**Input and output**
- [ ] All external input is validated with Zod (forms, params, search params, bodies, third-party responses)
- [ ] Error messages are user-safe, with no stack traces, Prisma errors, or internal details
- [ ] User content is rendered as plain text (no `dangerouslySetInnerHTML`)

**Uploads**
- [ ] JPEG/PNG only, < 5 MB, validated server-side by content before any Cloudinary upload
- [ ] EXIF/GPS stripped. No server-side fetching of user-supplied URLs

**AI**
- [ ] No AI calls added. The app makes none; a new AI feature needs a team decision and must meet §10

**Privacy**
- [ ] Chat messages are accessible only to loan participants. Closed loans are read-only
- [ ] Pickup locations never appear outside participant-only views (or N/A)
- [ ] Notification recipients are derived on the server from the community's active memberships. Content excludes emails, locations, and chats (or N/A)
- [ ] No secrets or PII in logs, fixtures, or commits

**Data and config**
- [ ] Prisma query API only, or a parameterized `Prisma.sql` with justification. No `$queryRawUnsafe`
- [ ] Migrations, data deletion, and destructive operations were explicitly approved by a human (and schema changes coordinated with Aarushi)
- [ ] No `.env*` files read, changed, or committed
- [ ] New dependencies or `next.config.ts` changes were approved, and their security impact noted
- [ ] No per-user or scoped data cached under a shared key

## 15. CI security gates

Issue #27. A gate is a check on every pull request to `main` that fails the PR.

| Gate | Where | Status |
| --- | --- | --- |
| Lint, Prettier (changed files), type check, unit tests, build | `ci.yml` job `checks` | Added (#27) |
| CodeQL static analysis (`javascript-typescript`, `security-extended` queries) | `codeql.yml`; alerts in the Security tab | Added (#27) |
| Database integration tests (authorization, cross-community and cross-user cases against real Postgres), no skips allowed | `ci.yml` job `integration-tests`, disposable PostgreSQL container | Added (#27). Migrations run only against that container (`docs/testing.md` §4) |
| `npm audit`, any severity fails | `ci.yml` job `dependency-audit` | Added (#27). 0 advisories on 2026-12-11 after `npm audit fix` (no `--force`) and the `effect` override (§13) |
| Gitleaks secret scan of the full Git history, redacted | `ci.yml` job `secret-scan` (Gitleaks 8.30.1, SHA-256 pinned) | Added (#27) |
| Gitleaks pre-commit hook on staged changes, redacted | `.githooks/pre-commit` | Added (#27). Each developer activates it (below) |
| E2E sign-in gate (redirect, forged session cookie, off-site `callbackUrl`) in a real browser | `ci.yml` job `e2e` | Added (#27) |
| AI PR review (C.L.E.A.R., §14 checklist, OWASP 2025) | `claude-review.yml` (`claude-code-action@v1`, read-only tools plus PR comments) | Added (#27). Fails until the Claude GitHub App and a secret are configured (`docs/deployment.md`) |
| Deployments only after every gate above passes | `ci.yml` jobs `deploy-preview`, `deploy-production` | Added (#27). Fail until Vercel is configured. `VERCEL_TOKEN` reaches only the Vercel steps; CI never runs production migrations |

Workflow rules: `permissions` are least privilege per job, checkout uses `persist-credentials: false`, and secrets are never available to pull requests from forks.

**Gate rules.** Never lower the `npm audit` level, use `npm audit fix --force`, downgrade a package, or skip a gate to make CI pass. Never commit with `--no-verify` to get past the hook. A finding is fixed, or recorded here with a decision and a date.

**Activate the pre-commit hook** (once per clone; the hook blocks every commit until Gitleaks is installed):

```sh
winget install --id Gitleaks.Gitleaks -e   # Windows; macOS: brew install gitleaks. Restart the terminal.
git config core.hooksPath .githooks
gitleaks version                           # 8.30.1 or later
```

**Gitleaks findings.** Output is redacted; never paste a secret value into an issue, PR or log. A real secret must be rotated, not just removed. A fake test value should be obviously fake (low entropy) or carry an inline `gitleaks:allow` comment, explained in the PR.
