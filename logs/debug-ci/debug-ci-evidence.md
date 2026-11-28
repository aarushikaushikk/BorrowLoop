# /debug-ci: demonstration evidence (issue #45)

The labels **Verbatim excerpt**, **Summary**, and **Annotation** are defined in [`README.md`](README.md). Every verbatim block comes from the actual Claude Code sessions: v1 from the recorded session log of that run, and v2 from the session in which it ran. Both were read-only diagnoses. Neither session changed application files, installed anything, mutated Git, or reran workflows.

---

## 1. Demonstration 1: skill v1

**Invocation (verbatim):**

```
/debug-ci 45058302848
```

**Skill revision.** v1, committed in `054753e` and archived as [`SKILL.v1.md`](../../.claude/skills/debug-ci/history/v1/SKILL.v1.md).

### 1.1 Run metadata

**Verbatim excerpt** (`gh run view 45058302848 --json …`, trimmed):

```
{"conclusion":"failure","createdAt":"2026-11-22T19:00:58Z","databaseId":45058302848,
 "displayTitle":"feat: US-1 Google authentication and community access","event":"pull_request",
 "headBranch":"feature/us1-google-auth-community","headSha":"55f0aed297c3238be68410a9ff686cc007164d9d",
 … {"completedAt":"2026-11-22T19:01:05Z","conclusion":"failure","name":"Install dependencies","number":4,
 "startedAt":"2026-11-22T19:01:04Z", …}, {… "conclusion":"skipped","name":"Lint","number":5, …} …
```

### 1.2 Log retrieval: the first attempt missed the cause

The first log command took the **tail** of the failed-step log.

**Verbatim excerpt** (`gh run view 45058302848 --log-failed | tail -n 60`, last lines):

```
Lint, type-check, and build	UNKNOWN STEP	2026-11-22T19:01:05.0884238Z npm error   --dangerously-allow-all-scripts
Lint, type-check, and build	UNKNOWN STEP	2026-11-22T19:01:05.0884756Z npm error     If `true`, bypass the `allowScripts` policy entirely and run every
Lint, type-check, and build	UNKNOWN STEP	2026-11-22T19:01:05.0885138Z npm error
Lint, type-check, and build	UNKNOWN STEP	2026-11-22T19:01:05.0885354Z npm error   --audit
```

That output is only npm's usage text. The session then noted *"Need the first error lines."* and ran a second command.

**Verbatim excerpt** (`gh run view 45058302848 --log-failed | grep -n "npm ci\|npm error" | head -n 25`):

```
177:Lint, type-check, and build	UNKNOWN STEP	2026-11-22T19:01:04.0414713Z ##[group]Run npm ci
181:Lint, type-check, and build	UNKNOWN STEP	2026-11-22T19:01:05.0820041Z npm error code EUSAGE
183:Lint, type-check, and build	UNKNOWN STEP	2026-11-22T19:01:05.0850107Z npm error `npm ci` can only install packages when your package.json and package-lock.json or npm-shrinkwrap.json are in sync. Please update your lock file with `npm install` before continuing.
185:Lint, type-check, and build	UNKNOWN STEP	2026-11-22T19:01:05.0852279Z npm error Missing: @emnapi/runtime@1.11.3 from lock file
186:Lint, type-check, and build	UNKNOWN STEP	2026-11-22T19:01:05.0853160Z npm error Missing: @emnapi/core@1.11.3 from lock file
```

> **Annotation.** npm prints its whole usage block after the real error, so the tail of the log held only consequences. The skill recovered with a second command, but v1 had no rule to look for the earliest cause-bearing line. That cost an extra round trip and could have produced a wrong diagnosis.

### 1.3 Revision inspection

**Verbatim excerpt** (lockfile history at the failed revision):

```
52d84cc core:0 runtime:0
1f5c258 core:0 runtime:0
03c23f3 core:1 runtime:1
```

**Verbatim excerpt** (`git show f311425 -- package-lock.json`, added lines, trimmed):

```
+    "node_modules/@emnapi/core": {
+      "version": "1.11.3",
…
+    "node_modules/@emnapi/runtime": {
+      "version": "1.11.3",
```

**Summary.** The commit that failed (`55f0aed`) didn't touch `package.json` or the lockfile. The two entries disappeared earlier on the branch: `03c23f3` still had them, while `1f5c258` and `52d84cc` didn't. Later, `f311425` ("fix: restore missing Linux dependencies in npm lockfile") restored both, and `git merge-base --is-ancestor` confirmed it was in the current HEAD.

### 1.4 v1 report

**Verbatim excerpt** (report, trimmed):

```
| Commit | `55f0aed297c3238be68410a9ff686cc007164d9d` (inspected locally) |
| Failed job / step | Lint, type-check, and build → Install dependencies (`npm ci`) |
| Did not run | Lint, Generate Next.js types, Type-check, Build |
…
- **Hypothesis:** The lockfile was regenerated or merge-resolved on Windows (in `1f5c258` or `52d84cc`). …
**Confidence:** High. …
### Limitations
- I did not check the logs of later CI runs on this PR, so I haven't confirmed CI is green now. That conclusion comes from the lockfile contents only.
- The Windows-regeneration explanation is unverified.
```

> **Annotation.** The diagnosis was correct, and the hypothesis was labelled correctly. Four gaps shaped v2:
> 1. Log retrieval was based on the tail.
> 2. `UNKNOWN STEP` was attributed by judgment rather than a rule.
> 3. The report had a single "Commit" row, which assumed `headSha` was what CI built, even though this was a `pull_request` run.
> 4. The existing fix was never checked against later CI.

---

## 2. Demonstration 2: skill v2

**Invocation (verbatim):**

```
/debug-ci 44941278963
```

**Skill revision.** v2 ([`SKILL.md`](../../.claude/skills/debug-ci/SKILL.md)), loaded from the working tree. It hadn't been committed when the run took place.

### 2.1 Run metadata

**Verbatim excerpt** (`gh run view 44941278963 --json …`, trimmed):

```
{"conclusion":"failure","createdAt":"2026-11-21T19:30:22Z",
 "displayTitle":"ci: add GitHub Actions workflow for lint, type-check, and build","event":"pull_request",
 "headBranch":"chore/github-actions-ci","headSha":"376ad799c8cfec919b6220e1467c9e7471d3eea6",
 … {"completedAt":"2026-11-21T19:30:41Z","conclusion":"failure","name":"Install dependencies","number":4,
 "startedAt":"2026-11-21T19:30:39Z", …}, {… "conclusion":"skipped","name":"Lint","number":5, …} …
```

### 2.2 First actionable error on the first attempt

**Verbatim excerpt** (step 3's filter, run once):

```
gh run view 44941278963 --log-failed | grep -n -m 40 -E 'npm (ERR!|error)|EUSAGE|ERESOLVE|##\[error\]|error TS[0-9]+|Error:|ERR_|Failed to compile|✖|FAIL ' ; echo "gh exit=${PIPESTATUS[0]}"
```

```
181:Lint, type-check, and build	UNKNOWN STEP	2026-11-21T19:30:41.1905323Z npm error code EUSAGE
183:Lint, type-check, and build	UNKNOWN STEP	2026-11-21T19:30:41.1927008Z npm error `npm ci` can only install packages when your package.json and package-lock.json or npm-shrinkwrap.json are in sync. Please update your lock file with `npm install` before continuing.
185:Lint, type-check, and build	UNKNOWN STEP	2026-11-21T19:30:41.1928399Z npm error Missing: @emnapi/core@1.11.3 from lock file
186:Lint, type-check, and build	UNKNOWN STEP	2026-11-21T19:30:41.1929038Z npm error Missing: @emnapi/wasi-threads@1.2.3 from lock file
…
gh exit=0
```

### 2.3 Attributing `UNKNOWN STEP`

**Verbatim excerpt** (step markers in the job log):

```
34:…	UNKNOWN STEP	2026-11-21T19:30:32.0235422Z ##[group]Run actions/checkout@v6
160:…	UNKNOWN STEP	2026-11-21T19:30:35.7500309Z ##[group]Run actions/setup-node@v6
177:…	UNKNOWN STEP	2026-11-21T19:30:39.9539824Z ##[group]Run npm ci
gh exit=0
```

**Summary.** Three independent signals agreed:

1. The error timestamp (19:30:41.19) falls inside step 4's window (19:30:39–19:30:41).
2. The nearest preceding marker is `Run npm ci`.
3. Step 4 is the only step with `conclusion: failure`.

The step was therefore attributed to **Install dependencies**.

### 2.4 Reported head SHA vs. checked-out revision

**Verbatim excerpt** (checkout output in the job log):

```
101:…	[command]/usr/bin/git -c protocol.version=2 fetch --no-tags --prune --no-recurse-submodules --depth=1 origin +de466596cc6ff98dbf09397c634b2d8bc68208d6:refs/remotes/pull/34/merge
128:…	HEAD is now at de46659 Merge 376ad799c8cfec919b6220e1467c9e7471d3eea6 into 3ffb9da9bc6f68098003084ed36460d6c4ce04a8
gh exit=0
```

The merge commit wasn't available locally (`fatal: Not a valid object name de466596…`), so the session read it through a GET request to the API.

**Verbatim excerpt** (`gh api repos/{owner}/{repo}/commits/de46659… --jq '[.parents[].sha, .commit.tree.sha]'`, then `git rev-parse 376ad79^{tree}`):

```
["3ffb9da9bc6f68098003084ed36460d6c4ce04a8","376ad799c8cfec919b6220e1467c9e7471d3eea6","e27ddcc08d64a7cde370c11dc747132d6be5cd61"]
e27ddcc08d64a7cde370c11dc747132d6be5cd61
```

**Summary.** The base (`3ffb9da`) is the parent of the head, and the merge tree is identical to the head tree. That means the content CI built is exactly `headSha`, and no base-branch changes went untested.

> **Annotation.** The checkout log names `refs/remotes/pull/34/merge`. The original task description for this demonstration referred to PR #35, as does the earlier CHANGELOG entry. This evidence records PR #34, the number shown in the log. The relationship between the two numbers wasn't checked, and no PR query was made.

### 2.5 Revision inspection

**Summary.** `git show --stat 376ad79` showed the head commit only adds `.github/workflows/ci.yml` (+60 lines). The workflow runs `npm ci` on `ubuntu-latest` with `node-version: 24`. At that revision, `package-lock.json` lists `@tailwindcss/oxide-wasm32-wasi` (optional, `cpu: wasm32`) with `@emnapi/core`, `@emnapi/runtime` and `@emnapi/wasi-threads` among its `bundleDependencies`, but it has no entry for `@emnapi/core`. The lockfile had last changed in `dc7d33a` (scaffold), so the drift came before this PR.

### 2.6 Checking later CI for the fix

**Verbatim excerpt** (`gh run list --workflow CI --branch chore/github-actions-ci --limit 20 --json …`):

```
[{"conclusion":"success","createdAt":"2026-11-21T21:11:09Z","databaseId":44950206171,"headSha":"95adea85a8a548344114cdc74f39232932d34b12","status":"completed"},
 {"conclusion":"success","createdAt":"2026-11-21T20:45:37Z","databaseId":44947969682,"headSha":"95adea85a8a548344114cdc74f39232932d34b12","status":"completed"},
 {"conclusion":"failure","createdAt":"2026-11-21T19:30:22Z","databaseId":44941278963,"headSha":"376ad799c8cfec919b6220e1467c9e7471d3eea6","status":"completed"}]
gh exit=0
```

**Verbatim excerpt** (`git diff 376ad79 95adea8 -- package-lock.json`, trimmed):

```
+    "node_modules/@tailwindcss/oxide-wasm32-wasi/node_modules/@emnapi/core": {
+      "version": "1.11.1",
…
+    "node_modules/@tailwindcss/oxide-wasm32-wasi/node_modules/@emnapi/runtime": {
+      "version": "1.11.1",
```

**Summary.** `git merge-base --is-ancestor 376ad79 95adea8` printed `desc`, so the fix commit is a descendant of the failed head. Both later runs on `95adea8` concluded `success`.

### 2.7 v2 report

**Verbatim excerpt** (report, trimmed):

```
| Reported head SHA | `376ad799c8cfec919b6220e1467c9e7471d3eea6` (inspected locally) |
| Checked-out revision | `de46659` (merge of head into base `3ffb9da`). Confirmed via the API: its tree `e27ddcc` is the same as the head's tree, so what CI built is the same content as `headSha` |
| Failed job / step | Lint, type-check, and build → Install dependencies (`npm ci`) |
…
- **Hypothesis:** The lockfile was generated on Windows with a different npm version. …
**Confidence:** High. Both the error and the missing lockfile entries are confirmed in the files.
…
- **Existing fix:** `95adea8 fix(deps): correct lockfile for reproducible CI installs`. … **CI status:** Verified by run 44947969682 (success) and run 44950206171 (success), both on `95adea8`.
```

> **Annotation.** All four new procedure steps produced concrete evidence in this run rather than simply being present in the skill. The platform and npm-version explanation is still explicitly a hypothesis.

---

## 3. Four evidence-based improvements (v1 → v2)

| # | Improvement | v1 evidence that motivated it |
| --- | --- | --- |
| 1 | **First actionable error, with `gh` exit status preserved.** Filter `--log-failed` for the earliest line that names a cause, and print `${PIPESTATUS[0]}`. | §1.2: `tail -n 60` returned only npm usage text, so a second command was needed. |
| 2 | **`UNKNOWN STEP` correlation.** Attribute errors using step timestamps, `##[group]Run` markers, and the failed-step conclusion. Report the error as unattributed if these conflict. | §1.2: every log line was `UNKNOWN STEP`, and v1 had no rule for mapping them to a step. |
| 3 | **Reported head SHA vs. checked-out revision.** Find the revision actually built (for `pull_request` runs, the merge ref), and use separate report rows for it and `headSha`. | §1.4: a single "Commit" row treated `headSha` as the built revision for a `pull_request` run. |
| 4 | **Later-CI check for existing fixes.** Use read-only `gh run list` plus an ancestry check, and report the fix as **Verified by CI** or **Not verified by CI**. | §1.4: `f311425` was identified, but whether CI later passed was left open. |

## 4. How v2 exercised each improvement

| # | v1 behavior | v2 behavior (evidence) |
| --- | --- | --- |
| 1 | Two log commands. The first missed the cause. | One command found `EUSAGE` and the missing entries at lines 181–186, and recorded `gh exit=0` (§2.2). |
| 2 | Step attributed implicitly. | Timestamp, marker, and failed-step conclusion agreed on Install dependencies (§2.3). |
| 3 | `headSha` assumed to be the built revision. | Checkout `de46659` identified, read via the API, and its tree matched the head tree `e27ddcc` (§2.4). |
| 4 | Fix `f311425` not verified by CI. | Fix `95adea8` confirmed as a descendant, with two `success` runs (`44947969682`, `44950206171`) (§2.6). |

## 5. Remaining limitations

- **Same failure category.** Both demonstrations are `npm ci` dependency-installation failures caused by lockfile drift. The skill hasn't been demonstrated on lint, type-check, build, test, or timeout/cancellation failures, so the ordering of the error-pattern filter and the attribution rules is untested for those categories.
- **Hypotheses not verified.** The explanation that the lockfile was regenerated on Windows or with a different npm version is unconfirmed in both runs.
- **Commands outside the literal allowlist.** All of these were read-only, but they weren't on the list for the version being run:
  - v1 used `tail`, `grep`, `head`, `sed`, `git merge-base`, and `git branch -a --contains`.
  - v2 used `sed -n` as an output filter.
- **Unversioned v2 skill.** v2 ran from an uncommitted working-tree `SKILL.md`. The committed v2 should match the version that ran.
- **PR number.** The v2 checkout log shows PR #34. The original task description said PR #35. The relationship wasn't verified.
- **Lockfile drift recurred.** `f311425` (the v1 fix) came after `95adea8` (the v2 fix). v2 noted this but didn't investigate it.
- **Partial output.** The quoted output is trimmed, and the v1 transcript was extracted from the local session log rather than exported from the UI.
