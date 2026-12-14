# US-8 (#21) sub-agent evidence: moderate the community

Branch `feature/21-community-moderation`, 2026-12-12. Sanitized: no credentials, raw transcripts or secret values.

## Actual sub-agent invocations

| # | Agent (defined in `.claude/agents/`) | Responsibility | Result |
| --- | --- | --- | --- |
| 1 | `test-writer` | RED step: behavioral tests from the AC, against interface stubs only | 7 new test files written, no hook rejections, nothing executed by the agent |
| 2 | `security-reviewer` | Read-only static review of 16 allowlisted files | 5 findings, 4 doc-drift notes, 12 verified controls |

A third, general read-only agent only quoted the secret-gate procedure from `.claude/skills/security-audit/references/safe-evidence.md`. It is not a named project agent. The agent definitions were not modified.

## Tests authored by `test-writer`

- `src/lib/moderation/moderation.test.ts`: report and decision schemas (AC1, AC3)
- `src/server/dal/reports.test.ts`: createReport, listOpenReports, decideReport against a fake client (AC1 to AC6)
- `src/server/notifications/moderation-notifier.test.ts` (AC5)
- `src/server/dal/notifications-moderation.test.ts`: notification views (AC5)
- `src/app/(app)/c/[communityId]/items/[itemId]/report-action.test.ts` (AC1, AC6)
- `src/app/(app)/c/[communityId]/admin/moderate-action.test.ts` (AC3, AC6)
- `prisma/moderation-reports.test.ts`: database suite, skipped without `TEST_DATABASE_URL`, **not executed**

RED run before implementation (stubs throwing / empty schemas): `Tests 157 failed | 11 passed (168)`, all failing on missing behavior, not import or config errors.

The main agent then wrote the implementation, one assertion-neutral edit to existing harnesses (added mocks for the new imports in `item-detail`, `item-booking`, `community-admin` tests; the borrower button count went from 1 to 2 because of the new "Report listing" button), and one extra regression test in `reports.test.ts` for finding F3.

## `security-reviewer` findings and outcomes

Gate before review: `GATE OK categories=10 records=0` over 16 allowlisted files (all path-validated).

| ID | Sev | Finding | Outcome |
| --- | --- | --- | --- |
| F1 | Low | Duplicate-report check is count-then-create (no unique index); no rate limit | **Duplicate race fixed in the final corrections below** (unique `Report.openKey`). General rate limiting not implemented (out of scope, needs a team decision) |
| F2 | Medium | Audit rows could be deleted by FK cascade from Item/Report | **Fixed.** `ModerationDecision.itemId` / `reportId` are nullable with `ON DELETE SET NULL`; schema and migration updated, `prisma migrate diff` matches |
| F3 | Low | "Removed" notification sent even if the listing wasn't changed | **Fixed.** Lender is only notified when the archive update matched; decision still recorded. Unit test added |
| F4 | Low | Archived listings hidden from members was unverified | **Verified** by reading: `availability.ts`, `loan-request-views.ts`, `loan-requests.ts`, `listings.ts` all filter on `PUBLISHED` |
| F5 | Info | Admins may decide reports on their own listing | Accepted, consistent with the US-2 self-review policy |
| n/a | | `in` checks on label maps | **Fixed** with `Object.hasOwn` |

Doc drift noted, not changed: architecture §4 lists `resolvedById`/`resolutionNote` on Report (decisions live on `ModerationDecision`); no Membership status field exists; security.md / architecture §11a don't list the new notification types.

## Verification (actual results, after corrections)

- `npm test`: `Test Files 76 passed (76)`, `Tests 1464 passed (1464)`
- `npx tsc --noEmit`: no output (clean), after `npx next typegen`
- `npx eslint src prisma`: no output (clean)
- `npx prisma validate`: valid; `npx prisma generate` run
- `npx prisma migrate diff` (old schema to new schema) produces SQL matching the committed migration

## Outstanding limitations

- Database suites `prisma/moderation-reports.test.ts` and `prisma/report-dedupe.test.ts` and both migrations have **not** been run against Postgres. Human runs `npm run test:db`; the migrations are unapplied.
- No general rate limiting of reports (F1): a member can still file reports on many different listings. Duplicate reports on one listing are now prevented atomically.
- DB-level immutability trigger not added; "can't be edited" holds for application code only (no update/delete path, asserted by tests).
- Removing a listing leaves existing loans and requests untouched (as specified).
- Removal reasons reuse the US-2 rejection list, so "Photo unclear" is selectable.
- UI components are not covered by component tests; the admin page's 403/not-found behavior relies on the existing guard.
- Reporting users, suspension/removal, appeals: not implemented (out of scope).

## Final corrections (after human review of the first pass)

Two focused issues were addressed. The full security assessment was not repeated.

1. **Atomic duplicate-report prevention.**
   - New nullable `Report.openKey`, **unique**, set to `reporterId:itemId` while a report is OPEN and cleared (`null`) when it is closed (dismiss, remove, or a sibling closed by a removal). The database therefore allows at most one open report per reporter per listing. Closing a report frees the key, so a member can report again later; different members can report the same listing.
   - `createReport` keeps its existing fast-path check; if two submits race past it, the unique violation (`P2002`) is mapped to `"already_reported"`, the same result a normal repeat gets. Other database errors still propagate.
   - Additive migration `20261212130000_report_open_key` (column, backfill of the earliest open report per reporter and listing, unique index). `prisma migrate diff` output matches it. **Not applied.**
   - Tests: unit tests in `src/server/dal/reports.test.ts` (open key written, `P2002` maps to `already_reported`, other errors propagate, key cleared on close). Concurrency regression in the new database suite `prisma/report-dedupe.test.ts` (8 parallel submits yield exactly one open report; two reporters both succeed; re-report after dismissal succeeds). **The database suite was written but not run.**

2. **Removed vs rejected in My Listings.**
   - `listMyListings` also selects the latest `REMOVE` row from the append-only `ModerationDecision` records for archived listings. Such a listing shows as "Removed by an admin" with the moderation reason and note. An archived listing without one stays "Not approved" with its review reason and note. A live listing is never shown as removed. No schema change.
   - Tests updated and added in `src/server/dal/my-listings.test.ts` and `src/app/(app)/c/[communityId]/my-listings/my-listings.test.ts`. Existing expectations changed only to include the two new null fields and the new selected relation.

Verification after the corrections: `npm test` `Test Files 76 passed (76)`, `Tests 1472 passed (1472)`; `npx tsc --noEmit` clean; `npx eslint src prisma` clean; `npx prisma validate` valid and client regenerated. No database was contacted, no migration applied, no Git commands that change state were run.

## AI disclosure

- **Tools used:** Claude Code (main implementation agent), the custom `test-writer` sub-agent, the custom `security-reviewer` sub-agent, and ChatGPT for implementation guidance. The ChatGPT use is stated by the human developer; Claude Code has no record of it.
- **Estimated AI-generated share:** roughly 85 to 90% of the lines in this change (code, tests and this evidence file) were AI-generated. This is an **estimate**, not a measured figure; it was not computed from the diff.
- **Human contribution:** the human set the requirements and acceptance criteria (issue #21, PRD), chose the workflow (use of the named sub-agents, one consolidated cycle), authorized the schema and additive-migration work on this branch, reviewed the first pass and requested the two corrections above, and performs all Git and GitHub operations (commits, pushes, pull requests). The human will also run the database suites and apply migrations to the test database.
