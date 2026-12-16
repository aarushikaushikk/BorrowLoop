# Sprint 1 Stand-ups

**Sprint:** Sprint 1 (Nov 19–30, 2026)
**Team:** Aarushi Kaushik, Pranav Sirnapalli

---

## Stand-up 1 (Update 1)

**Date:** Mon Nov 23, 2026

### Pranav

- **Done:** Got the Next.js project set up and configured Claude Code. Wrote the project docs (`CLAUDE.md`, PRD, architecture, testing and security) so we're both working from the same rules. Added the CI workflow, so lint, type-check and build now run on every PR. Finished Google sign-in and joining a community (US-1). Wrote up my HW4 session logs.
- **Next:** Start on availability (US-3), so lenders can block dates on their items. Also start the `/add-feature` skill for HW5.
- **Blockers:** None right now.

### Aarushi

- **Done:** Created the issues and milestones for all three sprints and set up the task board. Set up the database with Prisma and connected Cloudinary for photos. Finished listing an item from a photo (US-2): the photo goes to Cloudinary and Claude suggests the title, category and condition. Wrote up my HW4 session log.
- **Next:** Write up the Sprint 1 planning and stand-up notes, and tidy up anything left on US-2.
- **Blockers:** Some decisions are still open, like where we host the database and how people join a community.

### Problems We Hit

- Our first setup work (the Claude Code setup and the CI workflow) was merged into the setup branch instead of `main`. To get it into `main`, we had to raise a second PR for each one. It cost us some time but nothing broke.
- A few tasks are finished but their issues are still open, so the board doesn't match the issue list.

### Action Items

- **Both:** Always open feature PRs against `main`.
- **Both:** Close issues as soon as the work is done.
- **Pranav:** Start US-3.
- **Aarushi:** Write the Sprint 1 notes.

---

## Stand-up 2 (Update 2)

**Date:** Sun Nov 29, 2026

### Pranav

- **Done:** Finished availability (US-3): lenders can block and unblock dates, and there's now an item page. Built three HW5 skills, `/add-feature`, `/security-audit` and `/debug-ci`, and improved each one to a second version after trying it out. Got a head start on loan requests (US-5), writing the tests first.
- **Next:** Finish loan requests and get Aarushi to review them.
- **Blockers:** None.

### Aarushi

- **Done:** Finished the Sprint 1 planning and stand-up notes.
- **Next:** Plan for Sprint 2: the Playwright MCP server, Claude Code hooks and plain-words search (US-4).
- **Blockers:** HW5 is due Dec 6, and it'll compete with the Sprint 2 stories for time.

### Action Items

- **Pranav:** Put loan requests up for review.
- **Both:** Plan Sprint 2 together: US-4 to US-6 and the HW5 deliverables.
