# Sprint 1 Planning Meeting

**Date:** Thu Nov 19, 2026

**Sprint:** Thu Nov 19 – Mon Nov 30, 2026

**Attendees:** Aarushi Kaushik, Pranav Sirnapalli

**Milestone:** [Sprint 1](https://github.com/aarushikaushikk/BorrowLoop/milestone/1)

**Board:** [Sprint 1 view](https://github.com/users/aarushikaushikk/projects/5/views/2)

## Roles

- **Product Owners (PO):** Aarushi and Pranav
- **Scrum Master (SM):** Aarushi

## Sprint Goal

Set up the project foundation and the first listings: the Next.js scaffold, Claude Code setup, GitHub Actions CI, Postgres (Prisma) and Cloudinary, and the task board. Deliver HW4 (due Nov 22), plus US-1 (Google sign-in and community membership), US-2 (list an item from a photo) and US-3 (availability).

## Discussion

- Aarushi and Pranav agreed to set up the foundation first (scaffold, project docs, CI, database) so the user stories could build on it from day three.
- Work was split by area so that stories touching the same files stay with one person:
  - **Pranav:** Claude Code setup, CI/CD, authentication and community membership (US-1), and availability (US-3).
  - **Aarushi:** database and Prisma schema, Cloudinary, the task board, and photo-to-listing (US-2).
- The project docs (`CLAUDE.md`, PRD, architecture, testing and security) are written before any feature code, so both partners and Claude Code work from the same rules.
- HW4 is due Nov 22. Both partners keep annotated session logs of their Claude Code work.
- US-2 starts with Claude suggesting the listing fields from the photo and flagging prohibited items.

## Steps Agreed

1. Pranav finalizes the Next.js scaffold, configures Claude Code and adds the project docs.
2. Pranav adds the GitHub Actions CI workflow (lint, type-check, build).
3. Aarushi creates the Sprint 1–3 issues and milestones and sets up the task board.
4. Aarushi sets up Postgres (Prisma) and Cloudinary: first-pass schema, initial migration, upload helper and seed.
5. Pranav builds US-1 on top of the schema, then Aarushi builds US-2 on top of US-1's guards.
6. Both partners write their HW4 session logs.
7. Pranav builds US-3 once US-1 and US-2 are in place.

## Tasks Assigned

| Issue | Task / User Story | Owner |
|-------|-------------------|-------|
| #1 | Task 1: Set up Postgres (Prisma) and Cloudinary for images | Aarushi |
| #2 | Task 2: Set up CI/CD pipeline (GitHub Actions + Vercel) | Pranav |
| #3 | Task 3: Set up the task board | Aarushi |
| #4 | Task 4: Claude Code project setup (HW4 Part 1) | Pranav |
| #5 | Task 5: HW4 reflection and annotated session log (HW4 Part 4) | Aarushi |
| #6 | US-1: Sign up and join a community | Pranav |
| #7 | US-2: List an item from a photo | Aarushi |
| #8 | US-3: Set availability | Pranav |
| #9 | Sprint 1 planning, stand-ups and retrospective | Aarushi |

## Open Questions

- Database hosting, the final schema and how members join a community are still open (`docs/architecture.md` §12).

Acceptance criteria for each item are in the linked issue; user story criteria come from [docs/PRD.md](../../PRD.md) §5.
