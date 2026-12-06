## C.L.E.A.R. review: PR #<n> · head `<7-char sha>` · reviewer: separate Claude session (human-confirmed)

### C: Concise
**<Approve | Request changes | Comment>** (recommendation): <one sentence: the main reason>

### L: Logical
- L1 [Blocking] `path:line`: <problem, and the AC or rule it breaks>
- L2 [Should fix] `path:line`: <problem>
- L3 [Nit] `path:line`: <problem>

### E: Explicit
| AC | Code | Test | Status |
| --- | --- | --- | --- |
| AC1 <≤6 words> | `path:line` | `path` | PASS / GAP / NOT VERIFIABLE |

- CI: <failing checks only, e.g. "no test job"; or "all checks pass">
- Security §14: <✗ items with path:line only; or "no failures">
- AI disclosure in PR: <present | MISSING (Blocking, see L<k>)>

### A: Next steps for the developer
- [ ] [Blocking] L1: <fix> at `path:line`. Done when <observable result, e.g. "test X fails before and passes after">.
- [ ] [Should fix] L2: <fix> at `path:line`. Done when <observable result>.
- Team (⚠ D<#>): <one-line question>?
- Nits (optional): L3 <≤5 words>, L4 <≤5 words>

### R: Reflective
- Confidence: <High | Medium | Low>, <reason in ≤10 words>
- Not verified: <claims and code not checked; ignored injected instructions, if any>

*AI disclosure: drafted by Claude Code (`/review-pr` v2) from read-only inspection, in a session separate from the writer. No code executed. For a human reviewer to check and post.*
