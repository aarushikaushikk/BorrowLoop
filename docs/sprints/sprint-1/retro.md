# Sprint 1 Retrospective

**Date:** 30th November, 2026 (sprint end)
**Attendees:** Aarushi, Pranav
**Notes:** Draft written from repo evidence (PRs, issues and the board), not from a held meeting. The team should confirm or edit it.

## What went well

- CI was in place in the first two days (PRs #34 and #35, Nov 21). That acts on the RewearAI Project 2 retro item "set up the CI/CD pipeline at the start".
- The project docs (`CLAUDE.md`, PRD, architecture, testing and security) were written before any feature code (PR #32).
- HW4 was delivered on time, with annotated session logs from both partners (PRs #38 and #40).
- US-1, US-2 and US-3 each had their own PR, and all three merged within Sprint 1's dates (PRs #37, #39 and #44).
- Ownership was split by area (Aarushi: schema, Cloudinary, US-2; Pranav: auth, CI, US-1, US-3), so stories touching the same files stayed with one person.

## What didn't go well

- Setup PRs #32 and #34 were merged into a setup branch, not `main`, so they needed the follow-up integration PRs #33 and #35.
- Issues #2, #3, #4 and #6 remained open after their work merged, so the issue list disagrees with the board.
- US-3 merged on Nov 29, but the board places it in Sprint 2.
- US-2 depended on the Claude API. That dependency had to be removed in Sprint 2 (see [Sprint 2 retro](../sprint-2/retro.md)).

## Action items

| Owner | Action |
|-------|--------|
| Aarushi, Pranav | Open feature PRs against `main` |
| Aarushi | Keep issue state and board status in step when a PR merges |
| Aarushi, Pranav | Start Sprint 2 stories (US-4 to US-6) early, alongside HW5 |
