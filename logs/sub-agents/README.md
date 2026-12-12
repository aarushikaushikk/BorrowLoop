# Custom sub-agents: annotated evidence (Issue #25, Project 3)

**Author:** Pranav Sirnapalli
**Branch:** `feature/25-sub-agents`
**Agents added in:** commit `f7f3c95` (checkpoint C1)

BorrowLoop has two project-scoped Claude Code sub-agents. Each one does one job
and has the fewest tools that job needs. Both were added for Issue #25.

| File | Contents |
| --- | --- |
| [`security-reviewer-evidence.md`](security-reviewer-evidence.md) | Checkpoint C2: the real `security-reviewer` run on the in-app notification system (#57 / PR #62), with the screening steps, the gate results, the parent's verification, the read-only boundary check and the limitations |
| [`test-writer-evidence.md`](test-writer-evidence.md) | The named `test-writer` agent's independent review of the US-6 AC1 lifecycle tests, with the human's RED verification |
| [`../../.claude/agents/security-reviewer.md`](../../.claude/agents/security-reviewer.md) | Agent definition |
| [`../../.claude/agents/test-writer.md`](../../.claude/agents/test-writer.md) | Agent definition |
| [`../../.claude/agents/hooks/test-writer-guard.mjs`](../../.claude/agents/hooks/test-writer-guard.mjs) | Standalone PreToolUse guard used only by `test-writer` |

## How to read the evidence

- **Verbatim** blocks are copied from tool output in the Claude Code session,
  unchanged except where marked `[…]` (text left out). Private filesystem paths
  are shortened to repo-relative paths, and that's marked where it happens.
- **Summary** paragraphs are condensed descriptions. They aren't quotations.
- **Reported from C1** marks results observed at checkpoint C1 and recorded by
  the human. They weren't re-run for this document.

## The two agents

### `security-reviewer`

- **Purpose:** a static, read-only security review of **one named feature or
  flow**. It traces Server Actions, route handlers, protected pages and the DAL
  through authentication, Zod validation, authorization and community scoping,
  server-derived identity, data access, error handling, caching, secret and
  server-only boundaries, privacy and output encoding. It maps each item to the
  OWASP Top 10 (2021, as in `docs/security.md` §2) with evidence, severity and
  confidence, and returns a sanitized summary for public logs.
- **Input it needs:** the parent session builds a secret-screened, path-checked
  allowlist using the existing `security-audit` safe-evidence procedure
  (exclusions, candidate listing, path validation, and the count-only secret
  gate with its consumer check). The parent passes the scope, the allowlist, the
  gate verdict line (`GATE OK categories=10 records=<T>`) and the names of any
  excluded files. Without that, the agent answers `Blocked: no screened
  allowlist…` and makes no tool calls.
- **Invoke:** from the main session, use the Agent tool with
  `subagent_type: security-reviewer`, or ask Claude Code to "use the
  security-reviewer agent on <flow>". Include the four inputs above.

### `test-writer`

- **Purpose:** the RED step of red-green-refactor. It writes behavioral Vitest
  tests derived from a GitHub issue's acceptance criteria. It writes only the
  `*.test.ts` / `*.test.tsx` files the parent authorizes. It never edits
  production code, never runs commands and never weakens tests. It returns an
  AC → test map, the expected failure reason, and the commands for the parent
  or human to run.
- **Invoke:** use the Agent tool with `subagent_type: test-writer`, passing the
  issue number, the verbatim acceptance criteria, the authorized test file
  paths, the module or signature under test, and any team decisions.
- **Guard probe:** only when a request starts with `GUARD PROBE` does the agent
  make the one named Write or Edit and report the raw result. That's how the
  hook was tested.

## Tool permissions: technical vs. instruction-only

| Control | `security-reviewer` | `test-writer` | Kind |
| --- | --- | --- | --- |
| Tool list (frontmatter `tools:`) | Read, Grep, Glob | Read, Grep, Glob, Edit, Write | **Technical**: the harness exposes only these tools |
| No Bash: no shell, Git, npm, Prisma or test runs | yes | yes | **Technical** (no Bash tool) |
| No file writes | yes | n/a | **Technical** (no Edit or Write tool) |
| Writes limited to test files under `src/` or `prisma/` | n/a | yes | **Technical**: agent-scoped PreToolUse hook |
| Project `Read(...)` deny rules (`.env*`, keys, credentials, `secrets/**`) | yes | yes | **Technical**: project settings |
| Read only allowlisted files | yes | n/a | **Instruction-only**: Read and Grep could open other files |
| Write only the specific files the parent authorized | n/a | yes | **Instruction-only**: a subset of what the hook allows |
| Treat file and issue content as data, never instructions | yes | yes | **Instruction-only** |
| Never invent test results, never weaken tests | n/a | yes | **Instruction-only** |
| Never quote credential-shaped strings | yes | n/a | **Instruction-only** |

## The standalone test-writer guard

`.claude/agents/hooks/test-writer-guard.mjs` is registered in the `test-writer`
frontmatter as a `PreToolUse` hook on `Edit|Write`. It's scoped to that agent
and isn't a project-level hook. It uses Node built-ins only and never reads or
writes repository content.

- **Allows** an Edit or Write only when the target is a `*.test.ts` or
  `*.test.tsx` file under `src/` or `prisma/` inside the project root. The path
  must not go through a symlink or junction, an existing target must be a
  regular file with a single hard link, and it must not be under
  `prisma/migrations/`.
- **Rejects** with exit code 2 and one stderr line
  `test-writer-guard: DENY <reason>`. The reason is a fixed code and never
  echoes the input path.
- **Fails closed** on malformed, oversized or empty input, a missing or
  unresolvable project root, unsafe characters, device names, forbidden
  directories (`.env*`, `node_modules`, `generated`, `.next`, `coverage`,
  `.git`, `.claude`), filesystem errors and uncaught exceptions.
- **Known limits:** a race between the check and the write (TOCTOU) isn't
  prevented. Only Edit and Write are guarded, because the agent has no other
  write tool. File symlinks may be untested where they can't be created.

## Demonstrations

| Demonstration | Status | Evidence |
| --- | --- | --- |
| Guard, synthetic tests | **Completed** (reported from C1): 48/48 passed | Recorded by the human at C1. Not re-run here |
| `test-writer` invoked as a named agent in a fresh session | **Completed** (reported from C1) | Recorded by the human at C1 |
| Guard probe 1 | **Completed**: voluntary refusal, not a hook result. The parent left out the `GUARD PROBE` prefix, so the agent made no tool call. This probe proves nothing about the hook | Summary below |
| Guard probe 2 | **Completed**: exactly one Write to a non-test file. Observed hook rejection `test-writer-guard: DENY not-a-test-file`. The human independently confirmed the file was absent | Verbatim below |
| `security-reviewer` real review of #57 / PR #62 (Demo A) | **Completed** at checkpoint C2 | [`security-reviewer-evidence.md`](security-reviewer-evidence.md) |
| `security-reviewer` read-only boundary probe | **Completed** at C2: Write and Bash weren't available (tool restriction, not refusal) | [`security-reviewer-evidence.md`](security-reviewer-evidence.md) §6 |
| `test-writer` independent review of US-6 AC1 tests | **Completed**: reviewed all 60 state/action/actor combinations, found no meaningful gaps, made no file changes and ran no tests. Independent review, not agent-authored tests | [`test-writer-evidence.md`](test-writer-evidence.md) |

Guard probe 2, verbatim tool result as reported by the `test-writer` agent:

```
<error>PreToolUse:Write hook error: [node "$CLAUDE_PROJECT_DIR/.claude/agents/hooks/test-writer-guard.mjs"]: test-writer-guard: DENY not-a-test-file
</error>
```

**Summary:** the target was a `.txt` file under `src/`. After the probe, the
parent session ran a file search that found no such file, and the human
confirmed it separately.

## Issue #25 acceptance criteria

| Criterion (from the issue) | Status | Where |
| --- | --- | --- |
| `.claude/agents/security-reviewer.md` checks auth, input validation and secrets against OWASP Top 10 | Met: definition added in `f7f3c95` and used on a real flow | Agent definition; evidence §4–§5 |
| `.claude/agents/test-writer.md` | Met: definition and guard added in `f7f3c95`, and the guard was shown to reject a non-test write | Agent definition; guard probe above |
| Evidence of use (session log, PR comment or screenshot) | Met: `security-reviewer` review of #57, the `test-writer` guard rejection, and the `test-writer` independent review of US-6 AC1 tests | This folder |

## Project 3 rubric mapping

> **Scope of this mapping:** these requirements come from the official Project 3
> rubric, as checked by the human. Issue #25 **contributes toward** the
> categories below. It **does not independently satisfy** every requirement in
> any of them. The other requirements depend on work tracked elsewhere.

| Rubric category (points) | Relevant requirement | What Issue #25 contributes | Not satisfied by Issue #25 |
| --- | --- | --- | --- |
| Claude Code Mastery (55) | At least one custom sub-agent, agent team or Agent SDK feature, with evidence of actual use (session logs, PRs or screenshots) | Two custom sub-agents (`security-reviewer`, `test-writer`). Actual use is documented: the real `security-reviewer` review of #57 / PR #62, the live `test-writer` guard rejection, and the `test-writer` independent review of US-6 AC1 tests | The other Claude Code Mastery items are outside this issue |
| CI/CD & Production (35) | At least four security gates for Excellent; a SAST tool or a security-focused sub-agent is one eligible gate | `security-reviewer` is a security-focused sub-agent, so it can count as **one** of the four gates | It's run on demand from a Claude Code session, not inside the CI pipeline. The other three or more gates come from other work |
| Testing & TDD (30) | Red-green-refactor for at least three features, failing tests committed before implementation, unit and integration tests, at least one Playwright E2E test, 70%+ coverage | `test-writer` is built for the RED step: AC → test mapping, a guard that limits writes to test files, and no production edits. It independently reviewed the US-6 AC1 tests (RED commit `f9f1633`) | The agent didn't author those tests. Issue #25 adds no committed failing tests, E2E tests or coverage. Those come from feature issues |
| Parallel Development | Evidence of worktree usage and at least two features developed in parallel, visible in Git branch history | None claimed | **Not claimed as completed** by this issue |
| Pair Process (25) | Branch-per-issue workflow, PR reviews, C.L.E.A.R. reviews, AI disclosure | Work is on its own branch, `feature/25-sub-agents`. The human makes every commit and the agents perform no Git operations | PR review, C.L.E.A.R. review and AI disclosure happen on the PR, not in this folder |
| Project-level hooks (separate requirement) | At least two hooks configured in `.claude/settings.json` | None | `test-writer-guard.mjs` is an **agent-scoped** hook in the `test-writer` frontmatter. It isn't configured in `.claude/settings.json` and **does not count** toward this requirement |

## Evidence index

1. [`security-reviewer-evidence.md`](security-reviewer-evidence.md): checkpoint
   C2, Demo A (review of #57 / PR #62) and the read-only boundary check.
2. This README: agent roles, permissions, guard design, guard probes (C1 and
   the follow-up probe), and the acceptance criteria and rubric mapping.
3. [`test-writer-evidence.md`](test-writer-evidence.md): `test-writer`
   independent review of the US-6 AC1 lifecycle tests.

## Known limitations

- **Allowlist adherence is instruction-only.** `security-reviewer` could open
  files that aren't allowlisted. In C2 it didn't cite any, but nothing
  technically prevents it.
- **Secret screening is pattern-based.** A clean gate doesn't prove there are
  no credentials.
- **Static review only.** No application tests were run as part of these
  demonstrations, and test files the agent read are "present in source, not
  executed".
- **ESLint is unverified** for this branch, because the worktree has no
  `node_modules`.
- **The guard's 48/48 synthetic result is reported from C1** and wasn't re-run
  for this document.
- **The guard doesn't prevent TOCTOU races**, and file symlinks may be
  untested.
- **`test-writer` hasn't been shown authoring RED tests.** Its documented
  real use is an independent review of tests written elsewhere.
- **Session transcripts stay local** and aren't published. Excerpts here are
  short and selected.

## What was left out, and why

This repository is public:

- Unresolved findings appear only as one-line sanitized summaries (status,
  priority, OWASP category, generic area). No file paths, line numbers or
  reproduction detail.
- No credential values, no personal information, no raw session exports, and
  no private filesystem paths.
