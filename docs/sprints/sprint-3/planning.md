# Sprint 3 Planning Meeting

**Date:** Tue Dec 8, 2026
**Sprint:** Tue Dec 8 – Tue Dec 15, 2026 (Project 3 due Dec 15)
**Attendees:** Aarushi Kaushik, Pranav Sirnapalli
**Milestone:** [Sprint 3](https://github.com/aarushikaushikk/BorrowLoop/milestone/3)
**Board:** [Sprint 3 view](https://github.com/users/aarushikaushikk/projects/5/views/4)

## Roles

- **Product Owners (PO):** Aarushi and Pranav
- **Scrum Master (SM):** Aarushi

## Sprint Goal

Ship Project 3. Finish the borrowing stories carried over from Sprint 2 (US-4 to US-6), then trust and communication (US-7 ratings, US-8 moderation, US-9 loan chat). Complete CI/CD and security gates, reach ≥ 70% test coverage with Playwright E2E, and deliver the README, blog post, video and reflections. US-10 (pickup map) is a stretch goal.

## Discussion

- US-4, US-5 and US-6 carry over from Sprint 2 and come first, before US-7 to US-9.
- Notifications are built first and shared: US-2 listing review, US-5 declines, US-6 reminders and US-4 open requests all reuse the same notifier, instead of each story building its own.
- With the Claude API gone, US-4 needs a non-AI matching approach. Aarushi writes the plan before starting the code.
- Every open product question is recorded as a dated decision in `docs/architecture.md` §12 before its code is written.
- The last two days are kept for coverage, E2E tests, CI/CD and the final deliverables.
- US-10 has no owner and no map provider, so it stays a stretch goal. The Borrow Match agent stays on hold without the Claude API.

## Steps Agreed

1. Aarushi builds the notification system, then lets lenders view and block dates on listings awaiting review.
2. Pranav merges US-5, adds the decline notification using the shared notifications, then builds US-6 (lifecycle, overdue and reminders).
3. Pranav adds the custom `security-reviewer` and `test-writer` sub-agents.
4. Aarushi configures the Claude Code hooks, then builds US-4 (plain-words search) and US-7 (ratings).
5. Pranav builds US-9 (loan chat) and US-8 (moderation), then finishes the CI/CD pipeline.
6. Aarushi brings coverage to ≥ 70% with Playwright E2E and writes the Sprint 3 notes.
7. Both partners write the README, blog post, demo video and reflections.

## Tasks Assigned

| Issue | Task / User Story | Owner |
|-------|-------------------|-------|
| #10 | US-4: Ask for an item in plain words (from Sprint 2) | Aarushi |
| #11 | US-5: Request and approve a loan (from Sprint 2) | Pranav |
| #12 | US-6: Track hand-off and return (from Sprint 2) | Pranav |
| #15 | Task: Configure Claude Code hooks (from Sprint 2) | Aarushi |
| #16 | Task: Parallel feature development with git worktrees (from Sprint 2) | Aarushi |
| #20 | US-7: Rate after a loan | Aarushi |
| #21 | US-8: Moderate the community | Pranav |
| #22 | US-9: Chat about the loan | Pranav |
| #23 | US-10: Share a pickup spot on a map (stretch) | Unassigned |
| #24 | Task: `/create-pr` skill | Aarushi |
| #25 | Task: Sub-agents (security-reviewer, test-writer) | Pranav |
| #26 | Task: Writer/reviewer PRs with C.L.E.A.R. | Aarushi |
| #27 | Task: Complete CI/CD pipeline and security gates | Pranav |
| #28 | Task: Test coverage ≥ 70% and Playwright E2E | Aarushi |
| #29 | Task: README, blog post, video and reflections | Aarushi, Pranav |
| #30 | Sprint 3 planning, stand-ups and retrospective | Aarushi |
| #57 | Task: Notification system (listing review outcomes first) | Aarushi |
| #58 | Task: Lenders can view and block dates on listings awaiting review | Aarushi |

## Open Questions

- How notifications are delivered.
- How US-4 matches items without the Claude API.
- Rating direction, scale and trust-score formula for US-7.

Acceptance criteria for each item are in the linked issue; user story criteria come from [docs/PRD.md](../../PRD.md) §5.
