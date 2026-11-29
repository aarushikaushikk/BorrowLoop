# /debug-ci evidence (issue #45, HW5 Part 1)

Evidence for the custom `/debug-ci` Claude Code skill: two real demonstrations against failed BorrowLoop GitHub Actions runs, one per skill version.

| File | Contents |
| --- | --- |
| [`debug-ci-evidence.md`](debug-ci-evidence.md) | Both skill invocations, sanitized command output, the diagnosis reports, annotations, the four v1 → v2 improvements, a comparison, and remaining limitations |
| [`../../.claude/skills/debug-ci/SKILL.md`](../../.claude/skills/debug-ci/SKILL.md) | Current skill (v2) |
| [`../../.claude/skills/debug-ci/CHANGELOG.md`](../../.claude/skills/debug-ci/CHANGELOG.md) | Version history and rationale for each change |
| [`../../.claude/skills/debug-ci/history/v1/`](../../.claude/skills/debug-ci/history/v1/) | The v1 skill and changelog, archived unchanged from commit `054753e` |

## Demonstrations at a glance

| | v1 | v2 |
| --- | --- | --- |
| Invocation | `/debug-ci 45058302848` | `/debug-ci 44941278963` |
| Skill revision | Committed v1 (`054753e`) | v2 from the working tree (not yet committed at the time of the run) |
| Failure | `npm ci` `EUSAGE`, lockfile out of sync | `npm ci` `EUSAGE`, lockfile out of sync |
| Existing fix found | `f311425` | `95adea8` |
| Fix verified by later CI | No (not checked) | Yes: runs `44947969682` and `44950206171` |

## How to read the evidence

The evidence file uses three labels:

- **Verbatim excerpt**: copied from the session's actual tool output or report. The only edits are the redactions and trimming listed below, and `…` marks every omission.
- **Summary**: a condensed description of what happened. It isn't quoted output.
- **Annotation**: review notes on the approach and lessons learned. They were drafted in Claude Code from the recorded evidence at the author's request. They don't quote the author, and they don't add any evidence that the sessions didn't produce.

Sanitization:

- The author email from `git show` output has been removed and replaced with `[email removed]`.
- Local machine paths, IDE file-open notices, and the system context injected into the sessions have been left out.
- No credentials, tokens, or environment values appeared in the quoted output.
- Long JSON and npm usage text are trimmed with `…`.
