# Sprint 2 Standups

**Sprint:** Sprint 2 (Dec 1–7, 2026)
**Team:** Aarushi Kaushik, Pranav Sirnapalli
**Notes:** Async standups, drafted from GitHub PR and issue activity. There are no meeting transcripts. Dates are PR open and merge dates.

---

## Async Standup 1: HW5 Evidence and US-5 in Review

**Date:** 2nd December, 2026

### Done Since Last Standup

- **Pranav:**
  - Opened US-5 request and approve a loan (PR #47, Nov 30), built with the `/add-feature` v2 skill and TDD.
  - Opened the HW5 `/add-feature` demonstration evidence (PR #48, refs #13).
  - Opened the GitHub MCP integration and US-3 review evidence (PR #50, for #49).
- **Aarushi:**
  - No PRs opened or merged between Nov 30 and Dec 2.

### Doing Next

- **Pranav:** PostgreSQL MCP integration (#51), then get PR #47 reviewed.
- **Aarushi:** Playwright MCP (#14), the `/review-pr` skill for writer/reviewer PRs (#26), and US-4 (#10).

### Blockers / Concerns

- HW5 is due Dec 6, and its work competes with the US-4 to US-6 stories.

### Action Items

| Owner | Action |
|-------|--------|
| Pranav | Finish the PostgreSQL MCP work (#51) |
| Aarushi | Review US-5 (PR #47) |
| Aarushi | Start Playwright MCP (#14) |

---

## Async Standup 2: Claude API Removed, US-2 Reworked

**Date:** 6th December, 2026

### Done Since Last Standup

- **Pranav:**
  - HW5 evidence merged on Dec 4: `/add-feature` demonstration (PR #48), GitHub MCP (PR #50, closes #49) and PostgreSQL MCP with a read-only database role (PR #53, closes #51).
  - Documented read-only GitHub access for reviews (PR #54).
- **Aarushi:**
  - US-2 reworked as manual listings with admin review (PR #59, closes #7). Design: `docs/design/US2DESIGN.md`.
  - Added the `/review-pr` C.L.E.A.R. review skill (PR #55) and its v2 (PR #56), part of #26.
  - Opened #57 (notification system) and #58 (lenders block dates on listings awaiting review) as follow-ups from the US-2 rework.

### Doing Next

- **Pranav:** Get US-5 (PR #47) merged.
- **Aarushi:** Playwright MCP (#14) and the HW5 session logs.

### Blockers / Concerns

- The Claude API was removed from the app because of API credits. US-2's suggested fields and safety check no longer work, and US-4 and the Borrow Match agent (#17) both depended on Claude.

### Decisions

- **D6, D7 (2026-12-06):** listings are filled in by hand, uploads go to Cloudinary only, and every new listing stays hidden until a community admin approves it (`docs/architecture.md` §9.3, §12).
- The rejection reasons, including the prohibited-item categories, are recorded on #7 (`docs/PRD.md` US-2).

### Action Items

| Owner | Action |
|-------|--------|
| Aarushi | Record Playwright MCP evidence for US-2 (#14) |
| Aarushi, Pranav | Decide how US-4 matching works without the Claude API |

---

## Async Standup 3: HW5 Wrap-Up

**Date:** 7th December, 2026

### Done Since Last Standup

- **Aarushi:**
  - Connected the Playwright MCP server with a recorded US-2 run: photo listing → admin review → live (PR #60, #14).
  - Annotated HW5 session logs, including `/review-pr` v1 and v2 runs on PR #47 (PR #61).
- **Pranav:**
  - US-5 (PR #47) was in review with `/review-pr` findings.

### Doing Next

- **Aarushi:** Notifications (#57), then US-4 (#10) and US-7 (#20).
- **Pranav:** Merge US-5 (#11), then US-6 (#12) and the sub-agents (#25).

### Blockers / Concerns

- None of US-4, US-5 or US-6 finished in Sprint 2. All three move to Sprint 3, which already holds US-7 to US-10.

### Action Items

| Owner | Action |
|-------|--------|
| Aarushi | Write the HW5 retrospective (#18) and the Sprint 2 notes (#19) |
| Aarushi, Pranav | Move US-4, US-5, US-6, #15 and #16 to Sprint 3 on the board |
