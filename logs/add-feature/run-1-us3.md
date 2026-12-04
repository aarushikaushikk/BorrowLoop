# /add-feature run 1: US-3 "Set availability" (issue #8), skill v1

The labels **Verbatim excerpt**, **Summary** and **Draft annotation** are defined in [`README.md`](README.md). All excerpts come from the recorded Claude Code session for this run. Times are UTC transcript timestamps. Clock times printed inside the human's CMD output are local time (UTC−5).

## Run metadata

| | |
| --- | --- |
| Invocation (verbatim) | `/add-feature 8` |
| Session record | Local Claude Code session `9b541bb9-5456-4827-bcdb-086f73ee613a`, 2026-11-28 04:36 → 15:34 UTC. Not published (see README). |
| Skill revision | v1. The skill body injected into the session is identical to `SKILL.md` at `bbf3491`, except that `${CLAUDE_SKILL_DIR}` appears expanded. The session loaded the skill from the user-level skills folder rather than the repository, and its header reads `# /add-feature (v1)`. The templates weren't compared separately. |
| Branch / start | `feature/8-set-availability`, clean, starting at `4838b03` |
| Outcome | Three TDD cycles and eight human commits. PR [#44](https://github.com/aarushikaushikk/BorrowLoop/pull/44) merged 2026-11-29 07:23 UTC (19 files, +2,909 −4) |
| Executors | **Human:** every Vitest run (native Windows CMD), coverage, migrations, the build and the browser checks. **Claude:** code and tests, `npx next typegen`, `npx tsc --noEmit`, `npm run lint` and read-only Git. All commits were made by the human. |

---

## 1. Preflight: the test runner failed in Claude's shell

**Verbatim excerpt** (Claude's run, unit-only baseline, 04:37 UTC):

```
$ npx vitest run --exclude "prisma/**/*.test.ts" --exclude "src/lib/item-photos.test.ts"
 Test Files  34 failed (34)
      Tests  no tests
…
 FAIL  src/server/domain/access.test.ts [ src/server/domain/access.test.ts ]
TypeError: Cannot read properties of undefined (reading 'config')
 ❯ src/server/domain/access.test.ts:14:1
```

**Summary.**
1. All 34 files failed at suite load, so 0 tests ran. Claude then misdiagnosed the cause: *"Likely cause: `node_modules` is missing parts of Vitest"*, and proposed `npm ci`. The human ran it.
2. Claude re-ran the baseline and got the same failure (`EXIT=1`). It retracted the diagnosis (*"my earlier guess … was wrong. Vitest 5 bundles its runner"*) and proposed a drive-letter-casing hypothesis, which it marked as not yet confirmed. Its attempt to test that through PowerShell was blocked by the auto-mode permission classifier.
3. In total, Claude ran Vitest four times in its own shell. The human then ran a single file in native Windows CMD.

**Verbatim excerpt** (human, 04:50 UTC):

```
The native Windows CMD test succeeded:
- Working directory: C:\Users\…\BorrowLoop
- Vitest 5.1.1
- access.test.ts: 15/15 tests passed
- Exit code: 0

The failure appears specific to the Claude Code execution environment. Drive-letter casing is a
plausible explanation but is not conclusively verified.
…
Use human-executed CMD test commands whenever the Claude Code environment cannot run Vitest reliably.
Do not change dependencies, configuration or permission settings to work around this issue.
Record this platform-specific recovery as feedback for /add-feature v2.
```

The human-executed unit-only baseline then passed: `Test Files 34 passed (34)`, `Tests 512 passed (512)`, exit 0. The eight database-gated files were excluded.

> **Draft annotation (needs human review).** v1 had no category for "the runner never loaded". Its only rule was to treat an unreachable database as an environment problem. So the first failure was read as a dependency problem, which cost an unnecessary `npm ci`, and further shell attempts followed. A suite-load failure with `Tests no tests` is not behavioural RED evidence. v2 §4.2 now names it as an environment failure.

## 2. Intake, plan and approval (gates G1, G2)

**Summary.**
- **G1:** Claude asked about TDD designation (the issue has no `tdd` label), whether an item detail page was in scope, what counts as "unavailable", and the D13 date defaults.
- **The human's answers:** strict TDD; a minimal item page; lender blocks only, with approved-loan dates deferred to US-5; inclusive `@db.Date` ranges; UTC "today"; overlapping blocks allowed; owner-only mutations with no admin bypass.
- **Plan:** Claude proposed five cycles.
- **G2:** the human approved the plan with adjustments: a 200-character note limit, mutations on PUBLISHED items only, ended blocks hidden, the empty-state wording "No blocked dates", accessibility requirements, and an explicit concurrency requirement.

**Verbatim excerpt** (human, G2, 04:55 UTC):

```
Consolidate the five proposed cycles into three meaningful TDD cycles:
1. Calendar-date helpers and Zod validation.
2. Availability DAL and Server Actions.
3. Item detail page, lender controls and community listing navigation.

Preserve all proposed acceptance-criteria tests and security tests. Consolidating cycles must not
weaken test coverage or strict TDD.
```

## 3. TDD cycles

Every Vitest result below was run by the human in Windows CMD and pasted into the session. Claude ran typegen, `tsc` and lint at each checkpoint, and each exited 0. Full-suite figures are unit-only, with database-gated files excluded: 8 files at first, 9 from cycle 2 on.

| Cycle | Checkpoint | Targeted result | Full unit-only result | Commit |
| --- | --- | --- | --- | --- |
| 1: calendar dates and validation | RED | 2 files: 82 failed, 21 passed (103), exit 1 | not assessed | `14cc180` |
| | GREEN | 103/103, exit 0 | 36 files, 615/615, exit 0 | `b69151f` |
| | REFACTOR (ID schema reuse) | 103/103, exit 0 | 615/615, exit 0 | `cd4619f` |
| 2: availability DAL and Server Actions | RED, run 1 | 39 failed, 5 passed (44), exit 1 | not assessed | — |
| | RED, run 2 (after the approved test tightening) | 39 failed, 5 passed (44), exit 1 | not assessed | `a3d59d8` |
| | GREEN | 44/44, exit 0 | 38 files, 659/659, exit 0 | `e1b1507` |
| | REFACTOR (shared public block mapping) | 44/44, exit 0 | 659/659, exit 0 | `9e93080` |
| 3: item page, controls and navigation | RED, run 1 | 5 files: 47 failed, 63 passed (110), exit 1 | 47 failed, 666 passed (713), exit 1 | — |
| | RED, run 2 (after the listing-test fix) | listing file: 1 failed, 12 passed, exit 1 | 47 failed, 666 passed (713), exit 1 | `cd82407` |
| | GREEN | 110/110, exit 0 | 40 files, 713/713, exit 0 | `54cef33` |
| | REFACTOR | none needed, no files changed, no commit | — | — |

The tests passing at RED were explained in each checkpoint as fail-closed or lazy-client cases that a placeholder can't fail. None were forced to fail. US-3 added 201 unit tests: 103, 44 and 54 across the three cycles.

**Events during the cycles (summary):**
- **Concurrency strategy, decided during cycle 2 RED.** Claude proposed a parameterized `Prisma.sql` `SELECT … FOR SHARE` on the item and membership rows inside each mutation transaction. The human approved it before the RED commit.
- **Two test corrections before RED commits, both approved:**
  - The `deleteMany` scope test was tightened as defence in depth (cycle 2).
  - The listing-link regex was fixed (cycle 3). It had also captured the existing `/items/new` link.
- **Wrong predictions, corrected from the actual output.** Claude predicted 41 failed / 3 passed for cycle 2 RED; the actual result was 39 / 5. It said there were three concurrency tests; the actual number was four.
- **The human corrected the evidence wording three times:**
  - The exit code was checked with a separate `echo %ERRORLEVEL%`, not chained with `&`.
  - Regressions at RED were "not assessed".
  - The database exclusion count was nine files, not eight.
- **Cycle 3 REFACTOR.** The human told Claude not to manufacture a refactor. Claude reported "no refactor needed" with specific reasons, and there was no commit.

**Verbatim excerpt** (human, after cycle 1 RED, 05:17 UTC):

```
Two corrections to the RED checkpoint evidence:
- The Vitest command and echo %ERRORLEVEL% were executed separately in CMD, not combined with &.
- Regression testing was not performed at RED, so report regressions as not assessed at that checkpoint.
```

## 4. Final verification

| Check | Executor / environment | Result (as reported) |
| --- | --- | --- |
| Unit-only suite | human, CMD | 40 files, 713/713, exit 0 |
| Unit-only coverage (`--coverage`, same exclusions) | human, CMD | 713/713, exit 0. Statements 96.21%, branches 95.34%, functions 97.54%, lines 96.32% (target 70%) |
| Isolated database | human, WSL | Claude had proposed a disposable Docker container. Docker was unavailable, so the human installed PostgreSQL 18.6 in Ubuntu on WSL 2: a dedicated `borrowloop_us3_test` database, listening on localhost only. The human reported that Windows TCP connectivity and an identity query passed. No shared Neon database was used. |
| Migrations (`npx prisma migrate deploy`) | human, separately authorized | Two existing migrations applied, exit 0 |
| US-3 integration (`prisma/availability.test.ts`) | human, CMD | 31/31, exit 0, including **four** concurrency tests: membership removal, ownership transfer and unpublish each racing an add, and membership removal racing a remove |
| Full suite with database tests (`npx vitest run`) | human, CMD | 49 files, **820/820**, 6.11 s, exit 0 |
| Lint, typegen, `tsc` | Claude, Claude Code shell | exit 0 |
| Production build (`npm run build`) | human, CMD with database variables pointing at the isolated database | Next.js 16.4.6, 10/10 static pages, new item route registered, exit 0 |
| Manual browser checks | human | Passed: Google sign-in; joining a community; listing navigation; borrower view of blocked dates without lender controls; owner-only form; empty state; adding a block; overlapping ranges shown separately; reversed range rejected; private note visible to the owner; removing one range while keeping the others |
| Separate-account browser privacy check | — | **Not completed.** Cross-account privacy is covered only by the automated unit and integration tests. |

**Verbatim excerpt** (human, 15:33 UTC):

```
Incognito Google authentication was demonstrated. A separate-account browser privacy check was not
completed. Cross-account privacy and authorization are covered by passing automated unit and real
PostgreSQL integration tests.
```

The human said screenshots were "collected separately". They weren't part of the session, and this evidence doesn't rely on them.

**Summary of the final report (15:34 UTC).**
- Both ACs reported PASS, with the separate-account check noted as not done.
- CI was reported as partly meeting the definition of done, because it has no test step.
- The C.L.E.A.R. section was Claude's own expansion, explicitly *"not presented as the official course definition"*.
- The report ended with twelve feedback items for v2.

Nothing in the session or in PR #44 records a completed human C.L.E.A.R. review. PR #44 does have a teammate approval on GitHub.

## 5. Limitations of this run

- **Root cause of the runner failure:** the drive-letter-casing explanation was never verified.
- **Known US-3 behaviour, left as is:** blocks may still be added over dates reserved by an approved loan (PRD US-3 ⚠). US-5 later preserved this behaviour on purpose, and it's still an unresolved policy decision.
- **Provisional decisions:** "today" is UTC (D13).
- **Item not-found:** returns HTTP 200 with `noindex`, because of streaming.
- **Validation failures:** form inputs reset after a failed submission.
- **CI** runs lint, typegen, `tsc` and build only. It has no test step.

---

## 6. Problems observed in this run and the v2 response

Each row cites the v1-run evidence above and the v2 instruction that was added. Whether each v2 change helped in practice is assessed in [run 2](run-2-us5.md#7-how-the-v2-changes-were-exercised).

| Problem observed (section above) | v2 instruction ([`SKILL.md`](../../.claude/skills/add-feature/SKILL.md) at `9cc0cb5`) |
| --- | --- |
| A suite-load failure was treated as a dependency problem, which led to an unnecessary `npm ci` (§1) | §4.2 environment vs. behavioural table. §2 rule 3: reinstalling dependencies needs approval. §12: "Record it once, don't retry or reinstall" |
| Four Vitest attempts in a known-broken shell, plus a blocked PowerShell retry (§1) | §4.2 step 3: "Don't retry the same runner in the same environment" and hand the runner to human execution |
| Human-run results had no defined place, and the human had to correct the evidence wording (§3) | §4.2: "Every reported result records its executor…, environment…, command, result as printed and exit code". The checkpoint and final-report templates got executor/environment/exit-code columns and "awaiting human result" |
| Separate stops for intake, plan and each commit check. The human consolidated five cycles to three (§2, §3) | §6 step 4 (G1 only when something blocks), §8 "Size the cycles to the work", §9 "Between checkpoints" (the tree check opens the next step), §11 gates |
| Cycle 3 needed no refactor, and the human had to warn against an artificial one (§3) | §9 GREEN step 4 and REFACTOR: "Refactor: none needed" with a reason; no refactor commit |
| Two legitimate test corrections were needed before RED commits (§3) | §2 rule 5 and the §9 RED table row "A new test is itself wrong": explain it, get approval, then apply |
| Docker unavailable. An isolated WSL PostgreSQL was set up and verified (§4) | §4.1 lists the accepted isolated environments (WSL, native, Docker, PGlite, CI), requires an identity check, and allows reusing a verified database. §12: "No container runtime" |
| Unit, integration, concurrency, coverage, static-markup and browser evidence needed clearer separation. The browser privacy check wasn't completed (§4) | §8 "Scale verification to the risk". §10 step 3 "Keep evidence types separate", step 4: an unexecuted check leaves the criterion at NEEDS VERIFICATION |
| A C.L.E.A.R. definition was improvised during the final review (§4) | §10 step 8: list the framework as a human step, using the human's or course's definition |
| Predictions were wrong twice and corrected only from the real output (§3) | §2 rule 4: "Never fabricate or predict output … 'awaiting result' or 'not run', never 'passed'" |
