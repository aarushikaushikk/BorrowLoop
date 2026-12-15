# Sprint 1 Standups

**Sprint:** Sprint 1 (Nov 19–30, 2026)
**Team:** Aarushi Kaushik, Pranav Sirnapalli

---

## Async Standup 1: Project Setup and CI

**Date:** 21st November, 2026

### Done Since Last Standup

- **Pranav:**
  - Finalized the Next.js scaffold (PR #31).
  - Configured Claude Code and added the project docs: `CLAUDE.md`, PRD, architecture, testing and security (PR #32, brought into `main` by PR #33).
  - Added the GitHub Actions CI workflow for lint, type-check and build (PR #34, brought into `main` by PR #35).
- **Aarushi:**
  - Created the Sprint 1–3 issues and milestones, and set up the task board (#3).
  - Opened the Postgres (Prisma) + Cloudinary setup (PR #36): first-pass schema, initial migration, Cloudinary upload helper and seed.

### Doing Next

- **Pranav:** US-1 Google sign-in and community access (#6).
- **Aarushi:** Merge PR #36, then start US-2 (#7).

### Blockers / Concerns

- Several architecture decisions are still open (`docs/architecture.md` §12), including database hosting (D1), the final schema (D2) and how members join a community (D4).
- HW4 is due Nov 22.

### Action Items

| Owner | Action |
|-------|--------|
| Aarushi | Merge the Prisma + Cloudinary setup (PR #36) so US-1 and US-2 can build on the schema |
| Pranav | Finish US-1 (#6) on top of the new schema |
| Aarushi, Pranav | Write the HW4 annotated session logs |

---

## Async Standup 2: HW4 Delivered, US-1 and US-2 Merged

**Date:** 23rd November, 2026

### Done Since Last Standup

- **Pranav:**
  - US-1 Google authentication and community access merged (PR #37, Nov 22).
  - HW4 annotated session logs for the setup, CI and US-1 (PR #40).
- **Aarushi:**
  - Postgres (Prisma) + Cloudinary setup merged (PR #36, Nov 22), which closes #1.
  - HW4 annotated session log for task #1 (PR #38, refs #5).
  - US-2 list an item from a photo merged (PR #39). It uploads to Cloudinary and uses Claude to suggest the listing fields and flag prohibited items.

### Doing Next

- **Pranav:** US-3 availability (#8) and the HW5 skill work.
- **Aarushi:** Close out the Sprint 1 notes (#9) and follow up on US-2.

### Blockers / Concerns

- Issues #2, #4 and #6 stay open even though their work has merged, so the issue list and the board don't match.

### Action Items

| Owner | Action |
|-------|--------|
| Pranav | Start US-3 (#8) |
| Aarushi | Finish the Sprint 1 planning, standups and retro (#9) |
| Aarushi, Pranav | Close issues whose work has merged |

---

## Async Standup 3: US-3 and HW5 Skills

**Date:** 29th November, 2026

### Done Since Last Standup

- **Pranav:**
  - US-3 lender-blocked availability and the item detail page merged (PR #44), which closes #8.
  - HW5 skills: `/add-feature` v1 (PR #41, refs #13), `/security-audit` (PR #43, closes #42) and `/debug-ci` v1 and v2 (PR #46, closes #45).
- **Aarushi:**
  - #9 (Sprint 1 notes) closed on Nov 24.
  - No PRs opened or merged between Nov 24 and Nov 29.

### Doing Next

- **Pranav:** US-5 loan requests (#11). The PR opened on Nov 30 (PR #47).
- **Aarushi:** Sprint 2 work: Playwright MCP (#14), hooks (#15) and US-4 (#10).

### Blockers / Concerns

- US-3 merged inside Sprint 1's dates, but the board lists it under Sprint 2.

### Action Items

| Owner | Action |
|-------|--------|
| Pranav | Open the US-5 PR (#11) |
| Aarushi, Pranav | Plan Sprint 2: US-4 to US-6 and the HW5 deliverables (due Dec 6) |
