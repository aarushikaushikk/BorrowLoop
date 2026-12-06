# /review-pr changelog

This file is for people. The skill doesn't load it during a review.
Issue #26 (HW5 Part 1: writer/reviewer PRs with C.L.E.A.R.). Each entry separates what was designed, what was verified, and what hasn't been exercised yet.

## v1: unreleased (written 2026-12-05, pending human review and commit)

**Designed to fix the RED baseline** (`logs/review-pr/review-pr-evidence.md` §1). A no-skill reviewer of PR #47:
- invented its own C.L.E.A.R. (Context, Logic, Evidence, Architecture, Risks) → v1 hard rule 7 and §5 pin the course definition (Concise, Logical, Explicit, Adaptive, Reflective)
- never checked the writer PR's AI disclosure → v1 §5 E makes the check required, and a missing disclosure is Blocking
- cited functions, not lines → v1 §4 "Line numbers" requires head-side `path:line`
- didn't establish reviewer independence → v1 §3 gate
- ran long and mixed severity scales → v1 C section capped at 5 findings, single [Blocking]/[Should fix]/[Nit] scale
- had no paste-ready output → v1 §6 writes to `$TMPDIR`, outside the repo

**Verified:** see the evidence log §2 onward.
**Not yet exercised:** a real `/review-pr` invocation by the human in a fresh session.
