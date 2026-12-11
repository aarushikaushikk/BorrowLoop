<!--
BorrowLoop PR template (#27). Complete every section. A missing C.L.E.A.R. review
or AI disclosure blocks merge (CLAUDE.md "Definition of Done (security)").
Never paste secrets, tokens, .env values or raw MCP logs into this description.
-->

## Summary

<!-- What changed and why, in 2–4 sentences. -->

Closes #

## Acceptance criteria

| AC | Code | Test | Status |
| --- | --- | --- | --- |
| AC1 | `path:line` | `path` | PASS / GAP / N/A |

## Test evidence

<!-- Actual commands and output, never assumed results. Say who ran them and where. -->

| Command | Run by (human / Claude Code) | Environment | Result |
| --- | --- | --- | --- |
| `npm run lint` | | | |
| `npx tsc --noEmit` | | | |
| `npm test` | | | |
| `npm run test:db` | | | |
| `npm run build` | | | |

## Decisions and open questions

<!-- Team decisions this PR relies on (D# in docs/architecture.md §12), and any ⚠ items left open. -->

## Security checklist (`docs/security.md` §14)

<!-- Keep in sync with docs/security.md §14. Mark anything that doesn't apply as N/A with a reason. -->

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

## C.L.E.A.R. review

<!-- Required before merge: a review from a Claude session or agent that did not write this PR
(`/review-pr <n>`), or a human, posted as a PR comment using the C.L.E.A.R. headings:
Concise, Logical, Explicit, Adaptive, Reflective. -->

- [ ] Independent C.L.E.A.R. review posted (link):
- Reviewer: <!-- separate Claude session (`/review-pr` vN) / sub-agent / human -->
- [ ] Every [Blocking] and [Should fix] finding is resolved or answered in the thread

## AI disclosure

<!-- Required on every PR (#26). -->

- AI tools used: <!-- e.g. Claude Code (model), skills or sub-agents used; or "None" -->
- What AI did: <!-- e.g. drafted code and tests, docs, review -->
- What the human did: <!-- e.g. reviewed every diff, ran tests locally, made all commits -->
- [ ] A human reviewed all AI-generated changes and performed every Git and GitHub mutation
