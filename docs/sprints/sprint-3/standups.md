# Sprint 3 Standups

**Sprint:** Sprint 3 (Dec 8–15, 2026)
**Team:** Aarushi Kaushik, Pranav Sirnapalli
**Notes:** Async standups, drafted from GitHub PR and issue activity. There are no meeting transcripts. Dates are PR open and merge dates.

---

## Async Standup 1: Notifications and US-5 Merged

**Date:** 9th December, 2026

### Done Since Last Standup

- **Aarushi:**
  - In-app notification system merged (PR #62, #57). Admins are notified when a listing is submitted, and lenders when it's approved or rejected.
  - Opened "lenders can view and block dates on listings awaiting review" (PR #63, #58).
- **Pranav:**
  - US-5 request and approve a loan merged (PR #47, #11).

### Doing Next

- **Aarushi:** US-4 plain-words search (#10) and US-7 ratings (#20).
- **Pranav:** US-5's decline notification, US-6 loan lifecycle (#12) and the sub-agents (#25).

### Blockers / Concerns

- US-4 still needs a decision on matching without the Claude API.

### Decisions

- **D16 (2026-12-08, #57):** notifications are in-app only, stored as `Notification` rows, with no email. US-4, US-6 and US-8 add their own notification types (`docs/architecture.md` §11a).

### Action Items

| Owner | Action |
|-------|--------|
| Pranav | Use the notifier from PR #62 for US-5 declines and US-6 reminders |
| Aarushi | Decide US-4 matching and write the plan (`docs/design/US4PLAN.md`) |

---

## Async Standup 2: US-6, Sub-Agents and Hooks

**Date:** 12th December, 2026

### Done Since Last Standup

- **Pranav** (all merged on Dec 12):
  - Custom `security-reviewer` and `test-writer` sub-agents (PR #64, closes #25).
  - Borrower notified when a loan request is declined (PR #65, #11).
  - US-6 loan lifecycle, pickup, return and daily reminders (PR #66, #12).
  - Opened the CI/CD pipeline and security gates as a work in progress (PR #67, #27).
- **Aarushi:**
  - Claude Code hooks merged (PR #68, #15): protected files, format-and-lint on edit, and a test run on stop.
  - US-4 and US-7 in progress.

### Doing Next

- **Aarushi:** Merge US-4 (#10), US-7 (#20) and #58 (PR #63).
- **Pranav:** US-8 moderation (#21) and US-9 loan chat (#22), then finish CI (PR #67).

### Blockers / Concerns

- CI still needs Playwright E2E, automated AI review and the Vercel deployment (PR #67).
- #28 (≥ 70% coverage and Playwright E2E) hasn't started.

### Decisions

- **D18 (2026-12-12, #10):** US-4 uses keywords plus a hand-written synonym table, with no AI. Open requests notify every other member of the community.
- **D10 (2026-12-12, #20):** ratings go both ways, 1–5, once per participant per loan, and are final. The trust score is the mean in that community, shown from 3 ratings.

### Action Items

| Owner | Action |
|-------|--------|
| Aarushi | Merge US-4 and US-7 |
| Pranav | Open the US-8 and US-9 PRs |
| Pranav | Finish the remaining CI stages (PR #67) |

---

## Async Standup 3: US-4, US-7 and US-9 Merged

**Date:** 13th December, 2026

### Done Since Last Standup

- **Aarushi:**
  - US-4 ask for an item in plain words merged (PR #69, #10).
  - US-7 rate after a loan, with per-community trust scores, merged (PR #70, #20).
  - Lenders can view and block dates on listings awaiting review merged (PR #63, closes #58).
  - Opened Playwright MCP test cases for the shipped features (PR #73).
- **Pranav:**
  - US-9 loan chat with polling and unread counts merged (PR #72, #22).
  - Opened US-8 community moderation and listing reports (PR #71, #21).

### Doing Next

- **Aarushi:** Coverage and Playwright E2E (#28), the Sprint 3 notes (#30), and the README, blog post, video and reflections (#29).
- **Pranav:** Merge US-8 (PR #71) and finish CI/CD (PR #67, #27).

### Blockers / Concerns

- Project 3 is due Dec 15.
- US-10 (stretch) has no owner and no map provider (D11).
- The Borrow Match agent (#17) still needs a team decision.
- Board status lags GitHub for #11, #12, #22 and #25.

### Action Items

| Owner | Action |
|-------|--------|
| Aarushi | Update the board so #11, #12, #22 and #25 match their merged PRs |
| Aarushi, Pranav | Decide whether to drop US-10 and the Borrow Match agent for v1 |
| Pranav | Merge US-8 (PR #71) and finish CI/CD (PR #67) |
| Aarushi, Pranav | Record the demo video and write the reflections (#29) |
