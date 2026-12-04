# GitHub MCP: demonstration evidence (issue #49)

The labels **Verbatim excerpt**, **Summary**, **static**, **reported**, **CI** and **local, not MCP** are defined in [`README.md`](README.md). Everything below comes from one Claude Code session (interactive CLI, Opus 5.5) on 2026-12-02. The session was read-only: no repository, issue or PR changes, no Git mutations, and no tests, builds or database operations.

---

## 1. Task

The task (summarized from the prompt): perform an issue-to-implementation review of **US-3 (Set Availability)** in `aarushikaushikk/BorrowLoop`, using GitHub MCP tools for **all** GitHub retrieval and not the `gh` CLI, curl, web search or local files.

1. Identify the GitHub MCP tools available.
2. Retrieve issue #8: requirements, acceptance criteria, Definition of Done.
3. Retrieve PR #44: description, merge status, commits, files, diff, reviews.
4. Retrieve the GitHub Actions results.
5. Read the implementation at the PR's revision and compare it with each criterion.
6. Identify outstanding requirements and verification gaps.
7. Produce a traceability table, separating static evidence, reported test results and independently retrieved CI results.

## 2. Tools and calls

### 2.1 Tools exposed

**Summary.** The session's deferred-tool list showed **28** `mcp__github__*` tools, all read operations (`get_*`, `list_*`, `search_*`, `issue_read`, `pull_request_read`, `actions_get`, `actions_list`, `get_job_logs`). No create, update, comment or merge tools were exposed. The developer's interactive `/mcp` menu showed **29** tools. The difference wasn't investigated and is left as found (§7).

Schemas for nine tools were loaded with one `ToolSearch` call (a Claude Code built-in, not an MCP call).

### 2.2 MCP calls made: 21

| # | Tool · method | Purpose | Result |
| --- | --- | --- | --- |
| 1 | `get_me` | Identity and context | `pranav-sirnapalli` |
| 2 | `issue_read` · `get` | Issue #8 | Closed (completed) 2026-11-29 by `aarushikaushikk`. Closed by PR #44 (MERGED). 2 acceptance criteria, 5 Definition of Done items |
| 3 | `pull_request_read` · `get` | PR #44 metadata | Merged 2026-11-29 07:23. 8 commits, 19 files, +2909/−4. Head `54cef33` |
| 4 | `pull_request_read` · `get_files` | Files and patches | 126,411 characters, over the tool-result limit. Saved to a local file by Claude Code (§2.3) |
| 5 | `pull_request_read` · `get_commits` | Commits | 8 commits: 3 red → green cycles, 2 refactor commits |
| 6 | `pull_request_read` · `get_reviews` | Reviews | 1 `APPROVED` by `aarushikaushikk` on `54cef33`. No body returned |
| 7 | `pull_request_read` · `get_review_comments` | Inline threads | 0 |
| 8 | `pull_request_read` · `get_comments` | Conversation comments | 0 |
| 9 | `pull_request_read` · `get_check_runs` | Checks on head | 1: "Lint, type-check, and build", `success` |
| 10 | `pull_request_read` · `get_status` | Commit statuses | `pending`, 0 statuses (no status integrations; not a failure) |
| 11 | `actions_get` · `get_workflow_run` | Run 46161100008 | `pull_request` event, head `54cef33`, `success` |
| 12 | `actions_list` · `list_workflow_jobs` | Job steps | Install, Lint, Generate types, Type-check, Build: all `success`. No test step |
| 13 | `actions_list` · `list_workflows` | Workflows | 1: `CI` (`.github/workflows/ci.yml`) |
| 14–18 | `get_file_contents` ×5, `sha: 54cef33…` | Implementation and CI config at the PR revision | `src/server/dal/availability.ts`, `src/app/(app)/c/[communityId]/items/[itemId]/actions.ts`, `src/lib/validation/availability.ts`, `.github/workflows/ci.yml`, `src/app/(app)/c/[communityId]/items/[itemId]/item-detail-content.tsx` |
| 19 | `search_code` | Find the `Membership` model | Found `prisma/schema.prisma`. Results come from the default branch |
| 20 | `get_file_contents`, `sha: 54cef33…` | Schema at the PR revision | `Membership` has no `status` field |
| 21 | `actions_list` · `list_workflow_runs` (main, push) | CI after merge | Merge commit `fc374de`: `cancelled`. Next run on `74c2f4c`: `success` |

Not called: `get_diff` (the patches were already in `get_files`), `get_job_logs`, `get_commit`, `list_commits`.

### 2.3 Oversized response and the two shell commands

`get_files` returned more than the tool-result limit allows. Claude Code saved the full result to a file in the session's tool-results directory and returned this instead:

**Verbatim excerpt** (path shortened):

```
Error: result (126,411 characters) exceeds maximum allowed tokens. Output has been saved to …\tool-results\mcp-github-pull_request_read-….txt.
Format: JSON with schema: [{filename: string, status: string, additions: number, changes: number, patch: string}]
```

The session then ran **two shell commands**, both `python -I` scripts that read only that saved MCP output. Neither one contacted GitHub or read the local repository.

1. **Changed-file list.** Printed status, additions, changes and filename for each entry.

   **Verbatim excerpt** (trimmed):

   ```
   added 348 348 prisma/availability.test.ts
   modified 9 12 src/app/(app)/c/[communityId]/community-listings-content.tsx
   added 132 132 src/app/(app)/c/[communityId]/items/[itemId]/actions.ts
   …
   added 115 115 src/lib/validation/availability.ts
   added 205 205 src/server/dal/availability.ts
   ```

2. **Test titles.** A regex pulled added `it(`, `test(` and `describe(` titles from each test file's patch.

   **Verbatim excerpt** (trimmed):

   ```
   ## prisma/availability.test.ts 20
     - waits for a concurrent membership removal and then rejects the add
     - waits for a concurrent ownership transfer and then rejects the old owner
     - waits for a concurrent unpublish and then rejects the add
   …
   ## src/app/(app)/c/[communityId]/items/[itemId]/availability-actions.test.ts 23
     - passes the session user, never a submitted ownerId or userId, to the data layer
   ```

   The counts include `describe` blocks and miss `it.each` and multi-line titles. They are **not** test counts and don't confirm the PR's reported totals.

## 3. Issue #8 → PR #44

**Verbatim excerpt** (`issue_read` · `get`, trimmed):

```
"body":"**Story:** As a lender, I want to block out dates when my item isn't available so that I don't get requests I must decline.\n\n## Acceptance criteria\n- [ ] Given blocked dates, when a borrower views the item, then those dates show as unavailable\n- [ ] A lender can add and remove blocked date ranges only on their own items\n\n## Definition of Done\n- [ ] Every acceptance criterion is covered by a passing test\n- [ ] Auth and role checks on every server action and route touched\n- [ ] All input validated with Zod; no secrets in client code\n- [ ] CI green (lint, typecheck, tests)\n- [ ] PR reviewed with C.L.E.A.R.; AI disclosure in the PR description\n", …
"closed_by_pull_requests":{"references":[{"number":44,…,"state":"MERGED",…}],"total_count":1}, …
"state":"closed","state_reason":"completed"
```

**Verbatim excerpt** (`pull_request_read` · `get`, trimmed):

```
"changed_files":19,"commits":8,"deletions":4, … "head":{"ref":"feature/8-set-availability", … "sha":"54cef33a61a66c71395c711d26047c543fcd93e4"}, … "merged":true,"merged_at":"2026-11-29T07:23:13Z","merged_by":"aarushikaushikk", …
```

**Verbatim excerpt** (`pull_request_read` · `get_commits`, trimmed; email redacted):

```
{"sha":"14cc18076ff621da6d6bc65d3e4184f8b61b2b67", … "message":"test(us3): calendar-date helpers and blocked-range validation (red) (#8)","author":{"name":"pranav-sirnapalli","email":"[email removed]", …}}
…
{"sha":"54cef33a61a66c71395c711d26047c543fcd93e4", … "message":"feat(us3): item detail page, lender controls and listing navigation (green) (#8)", …}
```

**Verbatim excerpt** (`pull_request_read` · `get_reviews`, trimmed):

```
[{"id":6101893265,"state":"APPROVED", … "user":{"login":"aarushikaushikk", …},"commit_id":"54cef33a61a66c71395c711d26047c543fcd93e4","submitted_at":"2026-11-29T07:22:57Z", …}]
```

**Summary.** The PR description reports three TDD cycles, 713/713 unit and 820/820 regression tests passing, 31/31 PostgreSQL integration tests (including four concurrency tests) against a local PostgreSQL 18.6 in WSL 2, 96.21% statement coverage, and manual browser checks. It lists its own limitations: UTC dates pending D13, approved-loan availability deferred to US-5, streamed not-found returning HTTP 200, form inputs resetting after errors, no separate-account browser check, and that "The existing CI workflow does not execute tests." These are **reported** results.

## 4. Implementation read at the PR revision

All five implementation and config files, plus the schema, were read with `get_file_contents` pinned to `sha: 54cef33a61a66c71395c711d26047c543fcd93e4`. That is the PR's head, not the current `main`.

**Verbatim excerpt** (resource header returned by `get_file_contents`):

```
[Resource from github at repo://aarushikaushikk/BorrowLoop/sha/54cef33a61a66c71395c711d26047c543fcd93e4/contents/src/server/dal/availability.ts]
```

**Verbatim excerpt** (`src/server/dal/availability.ts`, `addBlockedRange`, trimmed):

```ts
  return getClient().$transaction(async (tx) => {
    const locked = lockedRowsSchema.parse(
      await tx.$queryRaw(Prisma.sql`
        SELECT i."id"
        FROM "Item" i
        JOIN "Membership" m ON m."communityId" = i."communityId" AND m."userId" = ${user.id}
        WHERE i."id" = ${input.itemId}
          AND i."communityId" = ${input.communityId}
          AND i."ownerId" = ${user.id}
          AND i."status" = 'PUBLISHED'
        FOR SHARE OF i, m
      `),
    );
```

**Verbatim excerpt** (`prisma/schema.prisma` at `54cef33`):

```prisma
model Membership {
  id          String        @id @default(cuid())
  userId      String
  communityId String
  role        CommunityRole @default(MEMBER)
  joinedAt    DateTime      @default(now())
```

**Summary of what was read (static):**

- `actions.ts`: both Server Actions call `getCommunityAccess` before reading anything else, validate `itemId` / `availabilityId` and the range with Zod, pass `{ id: user.id }` from the session to the data layer, and return one generic error message for every non-field failure.
- `availability.ts` (DAL): the read is scoped in the query to a PUBLISHED item in a community where the user has a membership. Members get dates only. The private note is added only when `ownerId === user.id`, and the owner ID is never returned. Mutations authorize and take share locks in one parameterized `Prisma.sql` statement inside a transaction, and the delete repeats the scope check.
- `validation/availability.ts`: real calendar dates, start not before today (UTC), end not before start, note trimmed to at most 200 characters, unknown fields dropped. Route params use a strict schema.
- `item-detail-content.tsx`: validates params, checks access, renders "Unavailable dates", and shows notes and controls only in the owner view.

Not read: `page.tsx`, the client components `blocked-dates-form.tsx` and `remove-block-button.tsx`, `src/lib/dates/calendar-date.ts`, and the US-1 guard `getCommunityAccess`. Conclusions about those files rest on the test titles and the files that call them.

## 5. GitHub Actions (CI), retrieved independently

**Verbatim excerpt** (`pull_request_read` · `get_check_runs`):

```
{"check_runs":[{"completed_at":"2026-11-28T15:41:16Z","conclusion":"success", … "name":"Lint, type-check, and build","started_at":"2026-11-28T15:40:30Z","status":"completed"}],"total_count":1}
```

**Verbatim excerpt** (`pull_request_read` · `get_status`):

```
{"sha":"54cef33a61a66c71395c711d26047c543fcd93e4","state":"pending","statuses":[],"total_count":0}
```

**Verbatim excerpt** (`actions_list` · `list_workflow_jobs`, step names and conclusions only):

```
Set up job: success · Check out repository: success · Set up Node.js: success · Install dependencies: success · Lint: success · Generate Next.js types: success · Type-check: success · Build: success · Post Set up Node.js: success · Post Check out repository: success · Complete job: success
```

(Reformatted from the JSON `steps` array. Names and conclusions are unchanged.)

**Verbatim excerpt** (`get_file_contents`, `.github/workflows/ci.yml` at `54cef33`, trimmed):

```yaml
concurrency:
  group: ci-${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true
…
      - name: Type-check
        run: npx tsc --noEmit

      - name: Build
        run: npm run build
```

**Verbatim excerpt** (`actions_list` · `list_workflow_runs`, branch `main`, event `push`, trimmed):

```
{"conclusion":"success","created_at":"2026-11-29T07:23:38Z","display_title":"Merge pull request #46 from aarushikaushikk/feature/45-debug-ci-skill", … "head_sha":"74c2f4c86f249c9fea01e63201bd58b97640fd06", … "id":46237790023, …}
{"conclusion":"cancelled","created_at":"2026-11-29T07:23:16Z","display_title":"Merge pull request #44 from aarushikaushikk/feature/8-set-availability", … "head_sha":"fc374de19e4d005136c101a8ef61def1b1173529", … "id":46237762473, …}
```

**What CI confirms:**

- **Confirmed:** on PR head `54cef33`, lint, Next.js type generation, type-check and build succeeded. The workflow has **no test step**, so CI verified none of the reported test results (the 713 unit, 820 regression or 31 integration tests) and none of the coverage figures.
- **Confirmed:** the `push` run on merge commit `fc374de` concluded `cancelled`. The next `push` run, on `74c2f4c` (the PR #46 merge, whose history includes #44), concluded `success`.
- **Inferred, not confirmed:** the cancellation was probably caused by `cancel-in-progress: true`, because the PR #46 merge started a run on `main` 22 seconds later. The cancelled run's jobs and logs weren't retrieved.

## 6. Acceptance criteria traceability

| Requirement | Implementation evidence (static) | Verification evidence | Status | Remaining limitations |
| --- | --- | --- | --- | --- |
| **#8 AC1:** borrowers see blocked dates as unavailable | `getItemAvailability` scopes the read to a PUBLISHED item and the user's community membership in the query, and returns blocks with `endDate >= today`. `BlockList` renders them under "Unavailable dates". Members get dates only | **Tests exist** in the diff (`item-detail.test.ts`, `dal/availability.test.ts`, `prisma/availability.test.ts`). **Reported:** passing locally. **CI:** not run | Implemented. Test results reported, not CI-verified | Blocks only; approved loans not shown. UTC "today" (D13). Streamed not-found returns HTTP 200. No separate-account browser check |
| **#8 AC2:** add and remove only on own items | Actions call the guard first. The DAL checks `ownerId = session user`, PUBLISHED status, community and membership in one locked, parameterized statement within a transaction. Admin status grants nothing | **Tests exist:** client `ownerId`/`userId` ignored, removed member and old owner rejected, four concurrency tests. **Reported:** 31/31 integration tests passing on local Postgres. **CI:** not run | Implemented. Test results reported, not CI-verified | `Membership` has no `status`, so "active membership" (PRD, `docs/security.md`) can't be enforced yet (D2/D4). Form inputs reset after errors |
| PRD US-3 AC2: approved loans count as unavailable (**local, not MCP**) | Not in this revision | — | Not implemented in PR #44 | See §7: US-5 work is in draft PR #47 |
| PRD US-3 AC3: server rejects overlapping requests (**local, not MCP**) | Not in this revision; no loan-request action | — | Out of scope for #8 | Belongs to US-5 |
| PRD US-3 AC4: start ≤ end, no past dates (**local, not MCP**) | `parseBlockedRange` | **Tests exist** (`validation/availability.test.ts`). **Reported:** passing | Implemented | UTC day boundary (D13) |
| DoD: passing test per criterion | Test files cover both criteria | **Reported** only | Partial | Not run in CI |
| DoD: auth and role checks on every action and route | Both actions and `item-detail-content.tsx` call the access guard. Ownership comes from the session | Tests exist | Implemented in the files read | `page.tsx` and the guard itself weren't read |
| DoD: Zod validation; no client secrets | Zod schemas cover IDs, ranges and route params. The DAL imports `server-only`. Raw SQL rows are Zod-parsed | Tests exist | No counter-evidence in the files read | A static read of some files isn't proof that the app has no vulnerabilities or client-side secrets. The client components weren't read |
| DoD: CI green (lint, typecheck, tests) | `ci.yml` has no test step | **CI:** lint, type-check, build `success` on `54cef33` | Partial | Tests missing from CI |
| DoD: C.L.E.A.R. review; AI disclosure | The PR description has an AI disclosure section | **Confirmed:** one `APPROVED` review, with 0 inline and 0 conversation comments | Approval confirmed; C.L.E.A.R. not verified | `get_reviews` returns no review body, so the C.L.E.A.R. content couldn't be checked |

## 7. Corrections and limitations

- **US-5 status (correction).** The demonstration report said "US-5 (#11) is still unimplemented." That statement came from local session memory, not MCP. The accurate position: US-5 is absent from the US-3 revision under review (`54cef33`), but its core workflow exists in **draft PR #47** (stated by the developer; not retrieved through MCP in this session). Notification delivery is still outstanding.
- **PRD provenance.** Issue #8 lists only two acceptance criteria. The extra PRD US-3 criteria (AC2–AC4) came from `docs/PRD.md` in the local working tree, which Claude Code loads as project instructions. They weren't retrieved through MCP and are labeled **local, not MCP** above. This is a deviation from the task's rule that all GitHub information should come from MCP.
- **Tool count.** The session's tool list showed 28 GitHub tools, while the interactive `/mcp` menu showed 29. The discrepancy is recorded and wasn't explained.
- **Cancelled run.** The cancellation of the run on `fc374de` is confirmed. Its cause (concurrency cancellation) is an inference (§5).
- **CI scope.** CI didn't run tests. The 820 regression, 713 unit and 31 integration results, and the coverage figures, are **reported** only.
- **Shell use.** The shell was used twice, only to parse the saved `get_files` output with Python (§2.3). No GitHub data came through the shell.
- **Code search.** `search_code` indexes the default branch, so the schema was re-read at the PR SHA.
- **Partial read.** Some changed files weren't read (§4). The test-title extraction is approximate and doesn't give test counts.
- **Out of scope.** Nothing was executed: no tests, builds or database access.

## 8. What MCP enabled, compared with the CLI workflow

Earlier HW5 evidence (for example [`../debug-ci/debug-ci-evidence.md`](../debug-ci/debug-ci-evidence.md)) gathered GitHub data with `gh run view`, `gh run list` and `gh api`, combined with local `git show`.

| | `gh` CLI workflow | GitHub MCP workflow (this session) |
| --- | --- | --- |
| Read-only guarantee | Depends on instructions and command choice. `gh` can write | Enforced by the server: the token is read-only, `X-MCP-Readonly: true` is set, and no write tools were exposed |
| Revision-specific code | Local `git show` / checkout, or `gh api` | `get_file_contents` with a `sha`, with no local checkout |
| CI | `gh run view --json`, text logs | Check runs, run metadata, per-step results and branch run history as JSON |
| PR context | Several `gh pr view` / `gh api` calls | One tool (`pull_request_read`) with 8 methods |
| Output size | Easy to filter with `--jq` / `grep` before it reaches the model | Large results overflow the limit and need local post-processing (§2.3) |
| Gaps | — | Review bodies not returned. `search_code` only covers the default branch |

## 9. AI disclosure and human oversight

- **AI:** Claude Code (Opus 5.5) chose and ran the 21 MCP calls and 2 parsing commands, analyzed the results, and wrote the traceability report. Afterwards, in the same session and at the developer's request, it drafted this documentation from those tool results, without making any new GitHub calls.
- **Human:** the developer set up the MCP server and token, ran the demonstration from the interactive CLI after the VS Code extension didn't expose the tools, supplied the corrections in §7 (draft PR #47, the 29-tool menu count), and reviews these files. The developer performs all Git operations.
- No screenshots or human annotations are included, and none were invented.
