# Sprint 3 Stand-ups

**Sprint:** Sprint 3 (Dec 8–15, 2026)
**Team:** Aarushi Kaushik, Pranav Sirnapalli

---

## Stand-up 1 (Update 1)

**Date:** Thu Dec 10, 2026

### Aarushi

- **Done:** Finished in-app notifications. Admins get a notification when a new listing is submitted, and lenders get one when their listing is approved or rejected. There's a notifications page with an unread count. Lenders can now open their own listing while it waits for review, block dates on it and see its photos. That's in review.
- **Next:** Set up the Claude Code hooks, then plain-words search (US-4) and ratings (US-7).
- **Blockers:** We still need to decide how search works without the Claude API.

### Pranav

- **Done:** Loan requests (US-5) are merged. Added two custom sub-agents: a security reviewer, and a test writer that can only edit test files.
- **Next:** Notify the borrower when a request is declined, using Aarushi's notifications. Then the loan lifecycle (US-6) and the demo for the sub-agents.
- **Blockers:** None.

### Decisions

- Notifications are in-app only, with no email. Every story that needs one (search, loans, moderation) reuses the same system.

### Action Items

- **Pranav:** Use the shared notifications for declines and reminders.
- **Aarushi:** Decide how search works and write up the plan.

---

## Stand-up 2 (Update 2)

**Date:** Sun Dec 13, 2026

### Pranav

- **Done:** Finished the sub-agent demo. Borrowers now get notified when a request is declined. Finished the loan lifecycle (US-6): lenders confirm pickup and return, borrowers can cancel, overdue loans are flagged, there's a My Loans page, and borrowers get a reminder the day before a loan is due. Finished loan chat (US-9): it refreshes every few seconds, shows unread counts, and becomes read-only once the loan is closed. Moderation (US-8) is in review. The full CI/CD pipeline is still in progress.
- **Next:** Get moderation merged and finish CI/CD.
- **Blockers:** CI still needs the Playwright tests, automated review and the Vercel deployment.

### Aarushi

- **Done:** Set up the Claude Code hooks: they block edits to protected files, format and lint each file after an edit, and run the tests when Claude stops. Finished plain-words search (US-4), which shows why each item matched and lets you post an open request when nothing fits. Finished ratings (US-7): both people rate each other after a return, and each community shows a trust score. Merged the work on listings waiting for review. Wrote Playwright test cases for search and ratings.
- **Next:** Test coverage and Playwright E2E, the Sprint 3 notes, and the README, blog post, video and reflections.
- **Blockers:** Project 3 is due Dec 15, so there's not much time left.

### Problems We Hit

- The pickup map (US-10) has no owner and no map provider.
- The Borrow Match agent can't go ahead without the Claude API.
- Some finished stories still show the wrong status on the board.

### Decisions

- Search uses keywords plus a small list of synonyms we wrote by hand, with no AI. An open request notifies everyone else in the community.
- Ratings go both ways, on a 1–5 scale, once per loan, and can't be changed. The trust score is the average in that community, shown once someone has three ratings.

### Action Items

- **Pranav:** Merge moderation and finish CI/CD.
- **Aarushi:** Update the board so every finished story shows Done.
- **Both:** Decide whether to drop the pickup map and the Borrow Match agent for v1.
- **Both:** Record the demo video and write the reflections.
