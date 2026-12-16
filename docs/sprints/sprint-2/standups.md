# Sprint 2 Stand-ups

**Sprint:** Sprint 2 (Dec 1–7, 2026)
**Team:** Aarushi Kaushik, Pranav Sirnapalli

---

## Stand-up 1 (Update 1)

**Date:** Thu Dec 3, 2026

### Pranav

- **Done:** Recorded the `/add-feature` demo for HW5. Connected the GitHub MCP server and used it to review the availability work. Connected the PostgreSQL MCP server with a read-only database user, so Claude can look at data but can't change it. Loan requests (US-5) are ready for review.
- **Next:** Write down our rule that Claude only gets read-only access to GitHub, then fix whatever comes up in the loan requests review.
- **Blockers:** Waiting on review for loan requests.

### Aarushi

- **Done:** Working on the `/review-pr` skill, which reviews a PR using the C.L.E.A.R. checklist.
- **Next:** Finish `/review-pr` and use it to review Pranav's loan requests. Then connect the Playwright MCP server.
- **Blockers:** HW5 is due Dec 6, so the borrowing stories might slip.

### Action Items

- **Aarushi:** Review loan requests with `/review-pr`.
- **Pranav:** Write up the read-only GitHub access rule.

---

## Stand-up 2 (Update 2)

**Date:** Mon Dec 7, 2026

### Pranav

- **Done:** Finished all the HW5 evidence for `/add-feature` and the GitHub and PostgreSQL MCP servers. Wrote up the read-only GitHub access rule. Working through the review comments on loan requests.
- **Next:** Get loan requests merged, then start the loan lifecycle (US-6) and the sub-agents.
- **Blockers:** None.

### Aarushi

- **Done:** Finished `/review-pr` (two versions) and ran it on loan requests. We lost access to the Claude API because of API credits, so I reworked photo listings (US-2): lenders now fill in the details themselves, and a community admin approves every new listing before anyone else can see it. Connected Playwright MCP and recorded it walking through a listing from upload to approval. Wrote my HW5 session logs. Added two follow-up tasks from the rework: in-app notifications, and letting lenders block dates on listings that are still waiting for review.
- **Next:** Notifications first, then plain-words search (US-4) and ratings (US-7).
- **Blockers:** Without the Claude API, plain-words search and the Borrow Match agent need a new plan.

### Problems We Hit

- Losing the Claude API mid-project meant redoing US-2 and rethinking search.
- HW5 took most of the week, so US-4, US-5 and US-6 didn't finish. They move to Sprint 3.

### Decisions

- Lenders fill in listings by hand, photos go to Cloudinary only, and every new listing stays hidden until an admin approves it.
- The rejection reasons are fixed, including the list of prohibited items.

### Action Items

- **Aarushi:** Write the HW5 retrospective and the Sprint 2 notes.
- **Both:** Decide how plain-words search works without the Claude API.
- **Both:** Move US-4, US-5, US-6, the hooks task and the worktrees task to Sprint 3.
