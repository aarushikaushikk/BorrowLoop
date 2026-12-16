# Sprint 2 Planning Meeting

**Date:** Tue Dec 1, 2026
**Sprint:** Tue Dec 1 – Mon Dec 7, 2026
**Attendees:** Aarushi Kaushik, Pranav Sirnapalli
**Milestone:** [Sprint 2](https://github.com/aarushikaushikk/BorrowLoop/milestone/2)
**Board:** [Sprint 2 view](https://github.com/users/aarushikaushikk/projects/5/views/3)

## Roles

- **Product Owners (PO):** Aarushi and Pranav
- **Scrum Master (SM):** Aarushi

## Sprint Goal

Deliver HW5 (due Dec 6): custom Claude Code skills, MCP servers and a retrospective. Start borrowing: US-4 (plain-words search), US-5 (loan requests) and US-6 (loan lifecycle).

## Discussion

- Sprint 1 delivered the foundation, US-1, US-2 and US-3. US-5 is already under way.
- HW5 is due Dec 6, so its deliverables come first. The borrowing stories run alongside it.
- HW5 is split by partner:
  - **Pranav:** the `/add-feature` skill evidence, and the GitHub and PostgreSQL MCP servers (with a read-only database role).
  - **Aarushi:** the `/review-pr` C.L.E.A.R. skill, the Playwright MCP server, and the HW5 retrospective.
- Feature PRs follow a writer/reviewer flow: the other partner reviews each story with `/review-pr` before it merges.
- The Borrow Match agent stays optional and unscheduled.

## Steps Agreed

1. Pranav records the `/add-feature` demonstration and connects the GitHub and PostgreSQL MCP servers.
2. Aarushi builds the `/review-pr` skill and uses it to review US-5.
3. Pranav finishes US-5 and addresses the review findings, then moves on to US-6.
4. Aarushi connects the Playwright MCP server and records a run against the app.
5. Aarushi starts US-4 once the HW5 work is in.
6. Both partners write their HW5 session logs, and Aarushi writes the HW5 retrospective.

## Tasks Assigned

| Issue | Task / User Story | Owner |
|-------|-------------------|-------|
| #10 | US-4: Ask for an item in plain words | Aarushi |
| #11 | US-5: Request and approve a loan | Pranav |
| #12 | US-6: Track hand-off and return | Pranav |
| #13 | Task: /add-feature skill v1 → v2 (HW5 Part 1) | Pranav |
| #14 | Task: Connect Playwright MCP servers (HW5 Part 2) | Aarushi |
| #15 | Task: Configure Claude Code hooks | Aarushi |
| #16 | Task: Parallel feature development with git worktrees | Aarushi |
| #26 | Task: Writer/reviewer PRs with C.L.E.A.R. (`/review-pr`) | Aarushi |
| #49 | Task: GitHub MCP integration | Pranav |
| #51 | Task: PostgreSQL MCP integration | Pranav |
| #18 | Task: HW5 retrospective | Aarushi |
| #19 | Sprint 2 planning, stand-ups and retrospective | Aarushi |

## Open Questions

- Whether several pending loan requests may overlap, and the maximum loan length (US-5).
- Who can cancel an approved loan, and how due-date reminders are delivered (US-6).

Acceptance criteria for each item are in the linked issue; user story criteria come from [docs/PRD.md](../../PRD.md) §5.
