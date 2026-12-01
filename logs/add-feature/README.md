# /add-feature evidence (issue #13, HW5 Part 1)

Evidence for the custom `/add-feature` Claude Code skill. It covers two real demonstrations on BorrowLoop user stories, one per skill version, and the v1 → v2 iteration between them.

`/add-feature` implements one GitHub issue with strict red-green-refactor TDD. It reads the issue's acceptance criteria, explores the code read-only, and presents a plan for approval. It then runs RED / GREEN / (REFACTOR) cycles that each end in a checkpoint report, and finishes with a verification report. Claude never mutates Git: the human makes every commit.

```
/add-feature <issue-number> [focus] [--dry-run]
```

| File | Contents |
| --- | --- |
| [`run-1-us3.md`](run-1-us3.md) | Run 1, skill v1: `/add-feature 8` (US-3, set availability). Includes the problems that motivated v2, mapped to the v2 instructions |
| [`run-2-us5.md`](run-2-us5.md) | Run 2, skill v2: `/add-feature 11` (US-5, request and approve a loan). Includes which v2 changes were exercised |
| [`../../.claude/skills/add-feature/SKILL.md`](../../.claude/skills/add-feature/SKILL.md) | Current skill (v2, committed in `9cc0cb5`) |
| [`../../.claude/skills/add-feature/history/v1/`](../../.claude/skills/add-feature/history/v1/) | v1 skill and templates, archived unchanged from `bbf3491` (blob hashes re-checked for this evidence) |
| [`../../.claude/skills/add-feature/CHANGELOG.md`](../../.claude/skills/add-feature/CHANGELOG.md) | Version history and the reason for each change |

## Demonstrations at a glance

| | Run 1 | Run 2 |
| --- | --- | --- |
| Invocation | `/add-feature 8` | `/add-feature 11` |
| Skill version | v1 (`bbf3491`) | v2 (`9cc0cb5`) |
| Story | US-3, issue #8 | US-5, issue #11 (depends on US-3) |
| TDD cycles / commits | 3 cycles, 8 human commits | 4 cycles, 10 human commits, plus a merge of `main` (`e665f80`) |
| New tests | 232 (201 unit + 31 integration) | 224 |
| Final full suite (human, CMD) | 820/820, 49 files | 1,044/1,044, 58 files |
| Concurrency (real PostgreSQL) | 4/4 | 7/7 |
| Coverage | unit-only: 96.21 / 95.34 / 97.54 / 96.32 % | `include` scope, with database tests: 97.60 / 96.50 / 98.08 / 97.69 % |
| Build | passed (human) | passed (human). CI lint, type-check and build passed |
| Browser checks | core checks passed; separate-account privacy check not completed | **NOT RUN** (deferred by the human) |
| PR | [#44](https://github.com/aarushikaushikk/BorrowLoop/pull/44), merged | [#47](https://github.com/aarushikaushikk/BorrowLoop/pull/47), **draft**. AC3 notification **BLOCKED** (D16). Not complete |

The skill itself was added in PR [#41](https://github.com/aarushikaushikk/BorrowLoop/pull/41) (merged).

## v1 vs. v2

| Area | v1 | v2 |
| --- | --- | --- |
| Runner fails in Claude's shell | No rule. In run 1: four retries, a wrong dependency diagnosis and an unnecessary `npm ci` | Classified as an environment failure. Recorded once, never retried or reinstalled, and handed to the human as exact CMD commands (§4.2) |
| Result reporting | Assumed Claude ran every command | Every result records executor, environment, command, output and exit code. Pending results say "awaiting human result" |
| Stops | Separate intake, plan and commit-check exchanges; a fixed number of cycles | G1 only when something blocks. Cycles sized to the work. The commit check opens the next step |
| REFACTOR | Always a checkpoint | Only when there's a real change. Otherwise "none needed", with a reason |
| Wrong tests | No procedure | Explain, get approval, correct. Never weaken a test to reach GREEN |
| Test database | Isolated mode, but no list of accepted environments | WSL, native, Docker, PGlite or CI; an identity check; a verified database can be reused |
| Verification | One combined result | Unit, integration, concurrency, coverage (with its scope), static component and browser evidence reported separately. Unexecuted checks become NEEDS VERIFICATION |

## HW5 Part 1 requirements (issue #13) → evidence

| Requirement | Evidence |
| --- | --- |
| `SKILL.md` with name and description metadata | [`SKILL.md`](../../.claude/skills/add-feature/SKILL.md) frontmatter |
| v1 takes the acceptance criteria, writes failing tests, commits RED, implements GREEN, refactors | [`history/v1/SKILL.v1.md`](../../.claude/skills/add-feature/history/v1/SKILL.v1.md); run 1 §3 (RED commits `14cc180`, `a3d59d8`, `cd82407`) |
| Used on at least two real tasks, with session logs | Run 1 (US-3) and run 2 (US-5), with sanitized excerpts from both recorded sessions |
| v2 committed with a note on what changed and why | `9cc0cb5`; [`CHANGELOG.md`](../../.claude/skills/add-feature/CHANGELOG.md); run 1 §6 |

## How to read the evidence

- **Verbatim excerpt:** copied from the session record. Edits are limited to the redactions below, and `…` marks every omission.
- **Summary:** a condensed account of what the session, Git or GitHub shows. It isn't a quotation.
- **Draft annotation (needs human review):** analysis written by Claude Code after the fact. It isn't the author's own wording and hasn't been approved by the author.

Test results reported by the human are quoted as the human reported them. Claude ran no tests, builds or database commands while preparing this evidence. It checked the figures against the session records, the commit stats in `git log`, and `gh pr view` / `gh pr checks`.

**Sanitization.** No raw session files are published. Local paths are shortened to `<repo root>` or `C:\Users\…`. No credentials, connection strings, tokens, environment values or email addresses appear. Screenshots the human collected separately weren't inspected and aren't relied on.

## Known gaps

- **Cycle 3 GREEN of run 2:** the result (31/31, 726/726) isn't in the session record. It's recorded on the human's statement; see run 2 §6.
- **Run 1's runner failure:** the drive-letter-casing explanation was never verified.
- **Run 2's transitive lock-wait diagnosis:** not proven conclusively, and the corrected helper wasn't re-run against the RED placeholders.
- **Templates:** only the injected `SKILL.md` text was compared with the committed versions, not the templates.
- **Not verified:** no human C.L.E.A.R. review is recorded for either PR. CI runs no tests for either PR.

## AI disclosure

Both demonstrations used Claude Code (Opus 5.5). This evidence was drafted by Claude Code from the local session records, read-only Git history and GitHub PR metadata, at the human's request. It's waiting for the human's review.
