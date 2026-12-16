# Sprint 1 Retrospective

**Date:** Mon Nov 30, 2026 (sprint end)
**Attendees:** Aarushi, Pranav

## What went well

- CI was running within the first two days. In Project 2 we said we'd set up CI/CD at the start, and this time we did.
- We wrote the project docs (`CLAUDE.md`, PRD, architecture, testing and security) before any feature code, so we were both building to the same rules.
- HW4 went in on time, with session logs from both of us.
- US-1, US-2 and US-3 were each built on their own branch, and all three were finished within the sprint.
- Splitting the work by area (Aarushi: database, Cloudinary, US-2; Pranav: auth, CI, US-1, US-3) meant we rarely touched the same files.

## What didn't go well

- Some of our setup work was merged into the setup branch instead of `main`, so we had to raise another PR to bring it into `main`.
- A few issues stayed open after the work was done, so the issue list and the board didn't match.
- US-3 was finished in Sprint 1, but the board still shows it under Sprint 2.
- US-2 relied on the Claude API, which caused trouble later (see the [Sprint 2 retro](../sprint-2/retro.md)).

## Action items

| Owner | Action |
|-------|--------|
| Aarushi, Pranav | Open feature PRs against `main` |
| Aarushi | Keep the issue list and the board in step when work finishes |
| Aarushi, Pranav | Start the Sprint 2 stories (US-4 to US-6) early, alongside HW5 |
