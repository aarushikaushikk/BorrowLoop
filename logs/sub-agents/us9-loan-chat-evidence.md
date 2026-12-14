# US-9 loan chat (#22): sub-agent evidence and AI disclosure

Branch: `feature/22-loan-chat`. Date: 2026-12-13. This file records what was actually run. It holds no credentials, no message content and no raw session logs.

## 1. Design decisions (made before the sub-agents ran)

- A chat thread is keyed by the **BorrowRequest** id. A request exists while it is pending and stays the loan's request (`Loan.requestId`) after approval, so one thread covers the whole lifecycle. No separate `Conversation` table.
- New tables (additive migration `20261213153000_loan_chat`): `Message` and `ConversationRead` (one read marker per participant).
- Participants are the request's borrower and the item's owner. Community admins get no automatic access. Every denial gives the same 403 from the JSON endpoints.
- Delivery is polling (3 s, one request at a time). No WebSockets and no new dependencies.

## 2. test-writer invocation (before implementation)

- Invoked as the named sub-agent `test-writer` (`.claude/agents/test-writer.md`) through the Agent tool. Its output was not simulated.
- Inputs: issue #22 acceptance criteria verbatim, the design decisions above, interface stubs that threw `not implemented`, and an authorized list of 7 test files.
- Hook rejections by the write guard: none.
- Tests it authored (all new):
  - `src/lib/validation/message.test.ts`
  - `src/server/domain/chat.test.ts`
  - `src/server/dal/messages.test.ts` (unit; in-memory fake of the Prisma delegates, no database)
  - `src/app/api/c/[communityId]/requests/[requestId]/messages/route.test.ts`
  - `src/app/api/c/[communityId]/requests/[requestId]/messages/read/route.test.ts`
  - `src/lib/chat/poller.test.ts`
  - `prisma/loan-chat.test.ts` (database suite, skipped without `TEST_DATABASE_URL`)
- Coverage of the criteria (its own map): AC1 thread on pending and approved, and the same thread after a real approval (database suite); AC2 outsider, admin, other-community, removed-member and unknown-request denials for list, post and mark-read; AC3 poller timing, no overlap, cleanup, `after` cursor, interval at most 5000 ms; AC4 0 / 1 / 1000 / 1001 characters after trimming, strict keys, plain-text storage; AC5 every closed state read-only and every open state writable, plus a post racing a return; AC6 own messages excluded, per-caller counts, monotonic own-row marker, no marking on another participant's behalf.
- RED run (the parent ran it against the stubs, before implementation): `npx vitest run --project unit` on the validation, domain, DAL and poller files gave `157 failed | 2 passed`, with the failures being the stub's `not implemented` error.
- The user asked for a single consolidated cycle, so there are no separate RED and GREEN commits.

## 3. Implementation (main agent)

Schema and migration, validation (`src/lib/validation/message.ts`), pure rules (`src/server/domain/chat.ts`), DAL (`src/server/dal/messages.ts`, `incoming-requests.ts`), route handlers (`src/app/api/c/.../messages/route.ts`, `.../read/route.ts`, helpers in `src/server/chat/http.ts`), poller (`src/lib/chat/poller.ts`), chat page and client thread, and chat links with unread counts on My loans, pending requests, a new "Requests for your items" section (so a lender can message before approving), and the item page.

Changes to the test-writer's files by the parent, stated openly:
- `messages.test.ts`: the fake's `$queryRaw` now returns `[]` instead of throwing. The test-writer had flagged this as open question 1. Row locks are raw SQL (`FOR SHARE`), which the fake can't interpret. Authorization never depends on their result, and the locking itself is covered only by the database suite, which has not been run.
- Existing tests updated for the new links and `requestId` field: `my-loans.test.ts`, `my-requests.test.ts`, `item-booking.test.ts`, with new tests for the chat link and unread badge.
- One test added to the route test for finding F3 below.

## 4. security-reviewer invocation (after implementation)

- Invoked as the named sub-agent `security-reviewer` through the Agent tool. Read-only. Its output was not simulated.
- Screening followed `.claude/skills/security-audit/references/safe-evidence.md` with `git`, scoped to 29 files:
  - Exclusions from the `Read(...)` deny rules in `.claude/settings.json`, plus `.env*`.
  - Path validation: lexical rule 5.1 passed; tracked-symlink check 5.2 found only mode 100644; reparse-point check 5.3 gave 29 OK. The files with brackets in their paths are matched literally by Git (checked).
  - Secret gate: `GATE OK categories=10 records=0`. The consumer check passed, but I ran a shortened equivalent of it, not the full block verbatim.
  - Scanned set: all 29 files were listed.
- Report summary: 5 findings, no high or medium. It reported no findings in the examined scope for participant-only access, IDOR, cross-community isolation, admin access, validation, XSS, terminal-state enforcement, sender-ID leakage or error leakage. Its concurrency conclusion (post takes `FOR SHARE` on the request and loan rows, then re-reads state; every status writer takes an exclusive lock on one of those rows) is a static analysis and has not been run against a database.
- It did not open `src/server/domain/loan-lifecycle.ts` and asked that `isTerminalLoanState` be confirmed to cover RETURNED, DECLINED and CANCELLED. Confirmed by the parent: `TERMINAL_LOAN_STATES` is exactly those three.

| ID | Severity | Summary | Outcome |
| --- | --- | --- | --- |
| F1 | Low (suspected, A04) | The `(createdAt, id)` polling cursor could skip a message that commits out of order | **Fixed in follow-up** (section 5a) |
| F2 | Low (confirmed, A04) | No rate limit on send and poll | Not fixed. Mechanism needs a team decision (`docs/security.md` §10). Limitation. |
| F3 | Informational (suspected, A01) | POST bodies were parsed whatever the content type | **Fixed**: `readJson` requires `application/json`, with a test |
| F4 | Informational (confirmed, A04) | Read marker has millisecond precision, so same-millisecond messages could be undercounted | **Fixed in follow-up** (section 5a) |
| F5 | Informational (confirmed, A01) | `postMessage` did not lock the membership row | **Fixed**: takes the same `lockMembership` share lock as the loan transitions |

Documentation drift it noted (keyed by request, lender admitted before approval) is addressed by the new "Implemented for #22" section in `docs/architecture.md` §11.

## 5. Verification, first pass (2026-12-13)

Unit tests 1767 passed, `tsc` clean, ESLint 0 errors and 3 warnings, `prisma validate` and `generate` fine, `npm run build` not run, database suite not run.

## 5a. Follow-up corrections (human request, same day)

The human asked for F1 and F4 to be resolved, the three ESLint warnings removed, regression tests added, and a production build. The security assessment was not repeated, and rate limiting (F2) and optional chat features were left out.

**F1, out-of-order cursor.** Two causes, both fixed:
- Server: `postMessage` now locks the request row `FOR UPDATE` (was `FOR SHARE`), so posts to one conversation are serialized, and sets each message's `createdAt` itself, after the lock is held, as `max(now, previous message + 1 ms)`. Commit order is therefore the same as `(createdAt, id)` order, so a cursor can't pass a message that commits later.
- Client: after the user's own post, the polling cursor is no longer moved to that message. Before, the cursor could jump past a message from the other person that hadn't been fetched yet. The merge is now a pure function (`src/lib/chat/merge-messages.ts`) that dedupes by id and keeps `(createdAt, id)` order.

**F4, marker precision.** The same strictly increasing `createdAt` means no two messages in a conversation share a timestamp, so `createdAt > lastReadAt` is exact for every message written after this change. Messages written before it (none exist: the migration has not been applied) would keep the old precision.

**Lint.** The three unused-parameter warnings in `poller.test.ts` are gone (typed `vi.fn<...>` signatures).

**Regression tests added** (unit, written by the parent, not by the test-writer):
- `src/server/dal/messages.test.ts`: a post gets a `createdAt` after the latest message even with the clock behind; two posts in one millisecond get increasing timestamps; a late-clock message is still delivered after the viewer's cursor; the post takes `FOR UPDATE` on the request row and `FOR SHARE` on the loan row (checked on the SQL text); the second of two quick messages stays unread after the first is marked read.
- `src/lib/chat/merge-messages.test.ts` (new): append, dedupe, a poll result placed before the user's newer own post, equal timestamps ordered by id.
- These were written alongside the fix. I did not run them against the old code, so they are not shown to fail without the fix.

| Check | Result |
| --- | --- |
| `npx vitest run --project unit` | 91 files, 1776 tests passed |
| `npx tsc --noEmit` | no errors |
| `npm run lint` | 0 errors, 0 warnings |
| `npm run build` | succeeded; the chat route is listed |
| `npx vitest run --project db prisma/loan-chat.test.ts` | **not run** (database not reachable; the human runs database suites) |

## 6. Limitations

- The database suite `prisma/loan-chat.test.ts` has not been executed. That includes the real-database race of a post against a return, serialized concurrent posts, and the same-thread-after-approval test. The unit tests use a fake that does not interpret raw SQL or row locks, so the serialization and the lock order are checked there only by the SQL text and by static reasoning. There is no database test for two simultaneous posts.
- The migration was written by hand and checked only with `prisma validate` and a successful build. It has not been applied anywhere.
- The UI (chat page, polling, composer) has no component or end-to-end test and was not exercised in a browser.
- Open finding F2: no rate limit on send or poll, and polling doesn't pause on hidden tabs. A mechanism needs a team decision. Not implemented on request.
- Serializing posts per conversation means two simultaneous posts wait for each other briefly. This is intended.
- The security review was not repeated after the follow-up. The changed lock mode and timestamp logic have not been independently reviewed.

## 7. AI disclosure

- Tools used: Claude Code (main session), the project sub-agents `test-writer` and `security-reviewer`, and ChatGPT for implementation guidance (as stated by the developer).
- Estimated share of AI-generated code and tests: roughly 85–90%. This is an estimate, not a measurement.
- Human work: the requirements, the issue #22 acceptance criteria, the decision to key chats by request, the instructions on scope and migrations, review of the result, and all Git and GitHub operations. No commits, pushes or pull-request actions were made by the AI.
