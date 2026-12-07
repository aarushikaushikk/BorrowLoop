# /review-pr changelog

Custom Claude Code skill for an independent, read-only C.L.E.A.R. review (Concise, Logical, Explicit, Adaptive, Reflective) of a BorrowLoop pull request (issue #26, HW5 Part 1). This file is for people. The skill doesn't load it during a review.

The original v1 skill, template and changelog are archived unchanged in [`history/v1/`](history/v1/): `SKILL.v1.md`, `templates/review.md` and `CHANGELOG.v1.md`.

## v2: 2026-12-05, released 2026-12-06 (work in progress)

**Status: released, still a work in progress.** v2 was run for real on PR #47 and PR #59 on 2026-12-06, each in a fresh session, and both runs are recorded in the evidence log (§3). Those runs showed gaps v2 doesn't fix yet (see "Known open items"), so a v3 is planned.

### v1 results

A subagent followed v1 on PR #47 (`logs/review-pr/review-pr-evidence.md` §2a). The independence gate was simulated, not exercised. I then ran v1 myself on PR #47 in a fresh session (§2b). The gate worked, and the run confirmed the same problems: 96 lines, findings repeated in C and L, a footer claiming the review was already posted, and the file in `$TMPDIR`.

- **Fixed from the baseline:** course C.L.E.A.R. headings, the writer PR's AI-disclosure check, `path:line` citations, and one severity scale. 3 citations were spot-checked against the head commit, and all were correct.
- **Problems found:** the review ran about 120 lines; L repeated C's findings; the footer claimed a human "checked and posted" the review before that had happened; and the review file sat in `$TMPDIR`, where it was easy to lose.

### Changes from v1, and why

1. **Review file at the repo root, gitignored.** The skill now writes only `pr-reviews/pr-<n>-<YYYYMMDD-HHMM>.md` at the repository root (folder created with `mkdir -p`). Hard rule 1 makes that file the only allowed write, and `/pr-reviews/` is added to `.gitignore`. *Why:* the review is easy to find next to the code it reviews, but it can't be committed by accident. The human posts it to GitHub.
2. **Short review, findings listed once.** The review is 40 lines or fewer (the empty template is 30). Each finding is one line and appears only in L. C is the verdict plus one sentence. E keeps the AC table and the AI-disclosure line, and gives CI and the `docs/security.md` §14 checklist one line each, failures only. R is two lines: confidence and "Not verified". The terminal shows only the verdict, the next steps and the file path. The footer now reads "For a human reviewer to check and post". *Why:* the v1 review was about 120 lines and repeated its findings, and the footer claimed a review had been posted before any human had posted it.
3. **A becomes "A: Next steps for the developer".** It's a `- [ ]` checklist: Blocking items first, then Should fix. Each item gives the fix, `path:line`, and a "done when …" that someone can check. ⚠ team decisions are one-line questions, Nits share one line at the end, and a review with no findings says "No changes required." *Why:* the developer gets a list they can work through and tick off, and "done when" says what counts as fixed.

Unchanged: invocation (`/review-pr <pr-number>`, manual only), the independence gate, read-only GitHub access, secret redaction, the untrusted-input rule, C.L.E.A.R. as the course defines it, the [Blocking] / [Should fix] / [Nit] scale, and the AI-disclosure check on the writer PR.

### Known open items (not addressed in v2, planned for v3)

- §4 step 4 still saves large diffs to the session scratchpad, which contradicts the new hard rule 1 (one allowed write).
- The A heading no longer contains the course word "Adaptive".
- These v1 pre-check gaps remain: citations aren't verified before writing; when the head commit isn't local, unchanged files are read from local `main`; the allowlist doesn't name read-only filters (`grep`, `sed -n`, `wc`, `cat`).
- The 40-line cap isn't enforced. Both real v2 runs went slightly over: 41 lines on PR #47 and 44 on PR #59.
- Both real v2 runs saved the PR diff to the scratchpad, so the first item above happens in practice.

### Demonstrations

1. **v1 pre-check (subagent):** PR #47, completed (evidence log §2a).
2. **v1 real run:** PR #47, 2026-12-05, fresh session, posted as a PR comment (§2b).
3. **v2 real runs:** PR #47 and PR #59, 2026-12-06, fresh sessions, both posted as PR comments (§3). Both verdicts matched what the PRs needed: Request changes on #47, Comment on #59.

Full evidence: [`logs/review-pr/review-pr-evidence.md`](../../../logs/review-pr/review-pr-evidence.md).

## v1: 2026-12-05

Initial version, written to fix the no-skill baseline. See [`history/v1/CHANGELOG.v1.md`](history/v1/CHANGELOG.v1.md).
