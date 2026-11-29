# /debug-ci changelog

Custom Claude Code skill for diagnosing failed BorrowLoop GitHub Actions runs (issue #45, HW5 Part 1).

The original v1 skill and changelog are archived unchanged (from commit `054753e`) in [`history/v1/`](history/v1/): `SKILL.v1.md` and `CHANGELOG.md`.

## v2 — 2026-11-28

### First demonstration (v1) results

`/debug-ci 45058302848` (PR #37, US-1 Google authentication):

- **Failed job / step:** Lint, type-check, and build → Install dependencies (`npm ci`).
- **Reported head SHA:** `55f0aed297c3238be68410a9ff686cc007164d9d`.
- **Error:** `EUSAGE` — `npm ci` refused because `package-lock.json` was missing `@emnapi/core@1.11.3` and `@emnapi/runtime@1.11.3`.
- **Revision inspection:** reading the historical lockfile confirmed both entries were missing.
- **Existing fix:** commit `f311425` restored both entries.
- **Hypothesis, correctly labelled:** lockfile regeneration on Windows dropped the optional entries (unverified).
- **Not done:** later CI outcomes were not checked, so whether `f311425` passed CI was left open.
- **Safety:** no application changes, installs, Git mutations, or workflow reruns occurred.

### Changes from v1, and why

1. **First actionable error, exit status preserved.** Step 3 now filters `--log-failed` for the earliest cause-bearing line (error codes such as `EUSAGE`, `npm error`, `error TS…`) instead of relying on trailing output, and prints `${PIPESTATUS[0]}` so a `gh` failure isn't hidden by `grep`. *Why:* npm's trailing lines ("A complete log of this run…", exit code 1) are consequences; the useful `EUSAGE`/missing-entry lines come earlier, and a plain pipe reports the filter's exit status, not `gh`'s.
2. **`UNKNOWN STEP` correlation.** When log lines carry `UNKNOWN STEP`, the error is attributed using step metadata (`startedAt`/`completedAt`, `##[group]Run` markers, failed-step conclusion); conflicting evidence is reported as unattributed. *Why:* `gh run view --log-failed` can label lines `UNKNOWN STEP`; v1 had no rule for mapping them to a step or for handling ambiguity, so attribution relied on judgment.
3. **Later-CI check for existing fixes.** New step 6 uses read-only `gh run list` (plus `git merge-base --is-ancestor`) to find runs that include the fix, and the report separates **Verified by CI** from **Not verified by CI**. *Why:* v1 identified `f311425` as the fix but never checked whether CI passed afterward.
4. **Reported head SHA vs. checked-out revision.** Step 4 checks for a checkout `ref:` override and searches the checkout step output for the revision actually built (for `pull_request`, normally the `refs/pull/<N>/merge` commit); if unavailable, the limitation is stated. The report has separate rows for both. *Why:* v1 treated `headSha` as the built revision, but `pull_request` runs build a merge with the base branch, so base-side changes could matter.

Unchanged: invocation (`/debug-ci <run-id>`, manual only), report structure (with the two rows and fix-status line above), security rules, and read-only policy. The allowed commands added (`gh run list`, `git merge-base --is-ancestor`, `grep`/`head`/`tail` as output filters) are all read-only.

### Demonstrations

1. **v1 demo:** run `45058302848` (PR #37) — completed; results above.
2. **v2 demo:** run `44941278963` (the PR adding the GitHub Actions workflow) — **completed**. The task description referred to PR #35; the run's checkout log shows `refs/remotes/pull/34/merge`. The relationship between the two numbers was not verified.
   - **Failed job / step:** Lint, type-check, and build → Install dependencies (`npm ci`), attributed from `UNKNOWN STEP` lines using the step's time window, the `##[group]Run npm ci` marker, and the failed-step conclusion.
   - **Error:** `EUSAGE`: missing `@emnapi/core@1.11.3` and `@emnapi/wasi-threads@1.2.3` from the lockfile. Found by the first log command (`gh exit=0`).
   - **Revisions:** reported head `376ad79…`; checked-out merge commit `de46659…`. A read-only API call showed the merge tree is identical to the head tree.
   - **Existing fix:** `95adea8`, verified by CI in two successful runs on that commit (`44947969682` and `44950206171`).
   - **Hypothesis, still unverified:** the lockfile drift came from the platform or the npm version.
   - **Limitation:** both demos are dependency-installation failures, so other failure categories haven't been demonstrated.

Full evidence: [`logs/debug-ci/debug-ci-evidence.md`](../../../logs/debug-ci/debug-ci-evidence.md).

## v1 — 2026-11-28

Initial version. See [`history/v1/CHANGELOG.md`](history/v1/CHANGELOG.md) for its intended behavior, constraints, and planned demonstrations.
