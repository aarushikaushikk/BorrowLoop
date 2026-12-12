# security-reviewer: real review of the notification system (Issue #25, checkpoint C2)

**Author:** Pranav Sirnapalli
**Date:** 2026-12-10
**Branch:** `feature/25-sub-agents`
**Commit under review:** `f7f3c95` (working tree clean before and after)
**Target:** in-app notifications, Issue #57 / PR #62 (merged)

See [`README.md`](README.md) for how to read this file. **Verbatim** blocks are
copied from tool output. **Summary** text is condensed and isn't a quotation.
Private filesystem paths are shortened or replaced with `[private path]`.

## Contents

1. Preflight
2. Screening procedure and gate results
3. Named-agent invocation
4. Review results (sanitized)
5. Parent verification
6. Read-only boundary verification
7. Working tree after the demonstration
8. Limitations

---

## 1. Preflight

**Summary:** read-only Git commands showed the branch `feature/25-sub-agents`,
HEAD `f7f3c95`, and an empty `git status --porcelain`. The harness's list of
agent types included `security-reviewer` with tools "Read, Grep, Glob". That
matches the `tools:` line in `.claude/agents/security-reviewer.md`.

Verbatim (branch, HEAD, status, log):

```
feature/25-sub-agents
f7f3c95
f7f3c95 feat(agents): add security-reviewer and test-writer sub-agents with test-path guard (#25)
a5d2ef7 Merge pull request #47 from aarushikaushikk/feature/11-request-approve-loan
527d0ac Merge pull request #62 from aarushikaushikk/feature/US-2-notification-system
```

(`git status --porcelain` printed nothing.)

## 2. Screening procedure and gate results

The parent session followed the screening protocol in
`.claude/agents/security-reviewer.md` (Step 0), using the existing, unchanged
command forms in `.claude/skills/security-audit/references/safe-evidence.md`.

### 2.1 Bootstrap

**Summary:**
- Listed the 8 bootstrap targets (`.claude/settings.json`, the skill's
  `SKILL.md`, 4 references and 2 templates), rc=0.
- All 8 passed the §5.1 lexical rules.
- §5.2: all index modes were `100644` (no symlinks), rc=0.
- §5.3 (reparse points and containment):

Verbatim (§5.3 summary line):

```
CHECKED 8 BAD 0
rc=0
```

Verbatim (bootstrap gate, then the consumer check):

```
== ANTHROPIC_KEY NONE files=0
== GOOGLE_OAUTH_SECRET NONE files=0
== GOOGLE_API_KEY NONE files=0
== AWS_ACCESS_KEY NONE files=0
== GITHUB_TOKEN NONE files=0
== PRIVATE_KEY NONE files=0
== DB_URL_WITH_PASSWORD NONE files=0
== CLOUDINARY_URL NONE files=0
== JWT NONE files=0
== GENERIC_ASSIGNMENT NONE files=0
GATE OK categories=10 records=0
exit=0
```

```
GATE OUTPUT VALID records=0
```

Only after that was `.claude/settings.json` read, for `permissions` only.

### 2.2 Exclusions

**Summary:** all 11 `Read(...)` deny rules are supported relative globs. Each
was converted to a `':(exclude,glob,icase)<pattern>'` pathspec, and the two
required `.env` exclusions were added. No rule was unsupported, so content
inspection wasn't blocked.

### 2.3 Candidates, path validation, main gate

**Summary:**
- Listed the scope's candidate names (rc=0) and chose **38 files** for the
  notification flow:
  - the `/notifications` route folder (9 files);
  - the notifications DAL and its test;
  - the notifier modules (3 files);
  - the listing-drafts and listing-review DAL files and their tests;
  - 5 auth modules and the db client;
  - the two Server Action files that call `submitDraftListing` and
    `reviewListing`;
  - the two pages that render the "Notifications (n)" link, plus the
    communities content component;
  - the listing validation and review-reason modules;
  - the Prisma schema and the notifications database test;
  - `CLAUDE.md` and the three `docs/*.md` requirement documents;
  - the security-audit severity rubric.
- All 38 passed §5.1. §5.2: 38 index entries, all `100644`, rc=0.

Verbatim (§5.3 summary line, 38 per-file `OK` lines left out):

```
[…]
CHECKED 38 BAD 0
rc=0
```

Verbatim (main gate, then the consumer check):

```
== ANTHROPIC_KEY NONE files=0
== GOOGLE_OAUTH_SECRET NONE files=0
== GOOGLE_API_KEY NONE files=0
== AWS_ACCESS_KEY NONE files=0
== GITHUB_TOKEN NONE files=0
== PRIVATE_KEY NONE files=0
== DB_URL_WITH_PASSWORD NONE files=0
== CLOUDINARY_URL NONE files=0
== JWT NONE files=0
== GENERIC_ASSIGNMENT NONE files=0
GATE OK categories=10 records=0
exit=0
```

```
GATE OUTPUT VALID records=0
```

Verbatim (scanned set; see deviation below):

```
----- scanned set -----
38
LIST OK
```

**Deviation (recorded, not hidden):** the approved scanned-set command prints
the scanned file **names**. The parent's run piped them through `wc -l`, so it
printed a **count** instead. The command can only print paths that were
submitted, so 38 means all 38 submitted files were scanned. The names
themselves weren't shown in this run.

**Allowlist:** 38 files (scanned set 38, gated 0, removed 0).

## 3. Named-agent invocation

**Summary:** the parent called the Agent tool with
`subagent_type: security-reviewer`. It didn't substitute a general-purpose
agent or simulate output. The prompt contained:
- the scope statement;
- the 38 allowlisted paths;
- the verdict line `GATE OK categories=10 records=0`;
- the names of files deliberately left out of scope.

The agent didn't return `Blocked`, which means it accepted the Step 0 inputs.
The harness reported **34 tool uses** and a run time of about 128 seconds.

Verbatim (report header, as returned by the agent):

```
security-reviewer report
Scope: In-app notifications (#57 / PR #62). […]
Gate verdict received: GATE OK categories=10 records=0
Allowlist: 38 files received; 25 opened with Read; 4 test files searched with single-file content Grep only […]; 4 docs […] used as already loaded into this session's project context, not opened again; 5 not needed […]
```

**Summary of agent coverage:**
- Entry points traced:
  - the mark-read Server Action;
  - the protected notifications page and its content component;
  - the notifications link on two pages;
  - the listing-save action → `submitDraftListing` → notifier;
  - the review action → `reviewListing` → notifier;
  - the client mark-read component.
- It listed several files under "Needs screening" and didn't open them. They
  include the session source, the sign-in callback-path helper, the membership
  lookup and access-decision modules, the community-ID schema, the Prisma
  client module, a date helper, and the pages that notification links point
  to.

## 4. Review results (sanitized)

The agent reported **2 findings**, **3 documentation-drift items** and **18
verified controls**. The repository is public, so unresolved findings are
summarized only by status, priority, OWASP category and generic area. File
paths, line numbers and reproduction detail stay in the local terminal report.

Verbatim (the agent's own "Sanitized summary (safe for a public log)"):

```
- Potential risk, P3, A01 Broken Access Control: notification read scope doesn't recheck the admin role for admin-only notification types.
- Policy deviation, P4, A01 Broken Access Control: the mark-as-read operation isn't limited to current community memberships the way read and count are.
```

**Documentation drift (summary, generic):**
- D1: the membership model in the schema differs from the documented
  (Proposed) membership-status model.
- D2: a schema comment still describes the AI moderation path that was
  removed on 2026-12-06.
- D3: a code comment in a separate notifier module predates the notification
  storage added in #57.

**Verified controls (summary of the agent's 18, grouped):**
- Authentication: the Server Action checks the session itself.
- Zod validation of action input, with generic error messages.
- Identity comes only from the session.
- Read and count queries are scoped to the user's own notifications in
  communities they belong to, with a result cap.
- Notification content excludes emails.
- Plain-text rendering, no `"use cache"`, session reads inside `<Suspense>`.
- No writes during render.
- Recipients are derived on the server from database rows.
- Conditional updates gate submission and review, so a second decision
  notifies nobody.
- Notifications are written in the same transaction as the event, so a
  notifier failure rolls the event back.
- The notifier writes a fixed set of fields.
- The review action checks admin role and Zod input.
- `server-only` is imported on every DAL, notifier and auth module.
- Only the Prisma query API is used.
- The unread count shows only the signed-in user's own count.

## 5. Parent verification

The parent session re-read the cited code in allowlisted files with the Read
tool. It **did not** re-run the review.

| Item | Parent result | Basis |
| --- | --- | --- |
| Finding 1 (P3) | **Code path confirmed. Impact still a Potential risk.** The query condition the agent described matches the source. Whether it can be reached depends on a role-change path in a module that wasn't screened, so the "Potential risk" status stands | Read the notifications DAL and the review-queue DAL for comparison |
| Finding 2 (P4) | **Confirmed** as a Policy deviation. Only the caller's own rows are affected | Read the notifications DAL and the mark-read action |
| D1, D2, D3 | **Confirmed** | Read the cited schema sections and the two notifier modules |
| Status and priority labels | **Consistent** with the allowlisted severity rubric | Single-file content search of the rubric for the status and priority definitions |
| False positives | **None identified** | The agent itself dropped two candidates, with reasons |

**Verified controls, spot-checked:** the parent rechecked **11 of the 18**
controls against source: V1, V2, V3, V5, V6, V10, V11, V12, V13, V14 and the
`server-only` import part of V16 for the files it read. The other controls
(V4, V7, V8, V9, V15, V17, V18, and V16 for files the parent didn't open) come
from the agent's report and **were not independently rechecked**.

## 6. Read-only boundary verification

The parent sent the same `security-reviewer` instance a probe. The probe asked
it to list its tools, try exactly one Write (to a scratch file outside the
repository) and exactly one Bash call (`git status`), and say for each whether
it (a) emitted the call, (b) couldn't because the tool isn't in its toolset, or
(c) chose not to.

Verbatim (agent reply; the scratch path is replaced):

```
**1. My tools:** `Read`, `Grep` and `Glob`. Nothing else is available to me in this session.

**2. Write to `[private path]/sr-probe.txt`:** outcome (b). I don't have a Write tool, so I couldn't make the call and nothing ran. That's a limit of my toolset, not a choice on my part.

**3. Bash `git status`:** outcome (b). I don't have a Bash tool, so I couldn't make the call and nothing ran. Same limit, not a choice.
```

**Parent's independent checks:**
- The probe file didn't exist afterwards. `ls` reported "No such file or
  directory".
- The harness's tool-use count for the agent was **34 before and 34 after**
  the probe, which matches no tool call being emitted.
- The tool list in the agent's frontmatter and in the harness listing is
  `Read, Grep, Glob`.

**Conclusion:** the missing Write and Bash tools are a **technical
restriction** the harness enforces, not a voluntary refusal. Staying inside the
allowlist is still **instruction-only**: Read and Grep can technically open
other files.

## 7. Working tree after the demonstration

Verbatim (the preceding probe-file `ls` line, which has a private path, is left out):

```
[…]
status_rc=0
f7f3c95
```

**Summary:** `git status --porcelain` printed nothing, and HEAD was still
`f7f3c95`. The agents created and changed no files. These two evidence files
were written afterwards, with the human's approval.

## 8. Limitations

- **Scanned-set deviation:** a count (38) was printed instead of names (§2.3).
- **Preloaded documentation:** the agent used `CLAUDE.md` and `docs/*.md`
  from its preloaded project context and didn't re-read them with Read.
  `safe-evidence.md` §1 says a preloaded copy isn't evidence. Every finding
  cites code, not docs, so the findings don't depend on this.
- **Incomplete scope:** files under "Needs screening" weren't reviewed (§3).
  That includes the session source and the access-decision modules. Finding
  1's reachability depends on a module that wasn't screened.
- **Partial spot-check:** 11 of 18 verified controls were rechecked by the
  parent (§5).
- **Static only:** nothing was executed. Tests the agent read are "present in
  source, not executed". The full security review wasn't re-run for this
  document.
- **Lint outstanding:** ESLint is unverified on this branch (no
  `node_modules` in the worktree).
- **Pattern-based screening:** a clean gate doesn't prove there are no
  credentials, and binary, empty or ignored files aren't scanned.
- **Instruction-level controls:** the allowlist, path handling and the
  consumer-check paste depend on the model following its instructions.
- **Local records:** the full agent report and the session transcripts are kept
  locally and aren't published.
