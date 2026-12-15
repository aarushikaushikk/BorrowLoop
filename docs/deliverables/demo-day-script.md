# BorrowLoop: Demo Day script (10 minutes)

**Presenters:** Aarushi (A) and Pranav (P) · **Date:** December 15, 2026

| Time | Section | Speaker | Slide or screen |
| --- | --- | --- | --- |
| 0:00–1:00 | Problem statement | A | Title slide, then problem slide |
| 1:00–3:00 | Architecture overview | A, then P | Architecture diagram |
| 3:00–6:30 | Live demo | A and P (two browser windows) | The app |
| 6:30–9:00 | AI workflow showcase | P, then A | `CLAUDE.md`, hooks, skills, CI |
| 9:00–9:30 | Close | A | Takeaway slide |
| 9:30–10:00 | Buffer | — | — |

Spoken lines are in quotes. Everything else is a stage direction. At a normal pace (about 140 words a minute) the spoken parts fit with roughly 30 seconds to spare.

---

## 1. Architecture diagram

The diagram and the table of files behind each box are in [architecture-diagram.md](architecture-diagram.md). The raw Mermaid source is in [architecture-diagram.mmd](architecture-diagram.mmd), ready to paste into mermaid.live and export a PNG for the slide.

---

## 2. Problem statement (0:00–1:00) · Aarushi

> "Most of us own a drill, a camera or a tent that sits unused most of the year, while someone two doors down buys a new one for a single weekend.
>
> **The problem:** students and neighbors can't easily borrow everyday items from people they already live near. Group chats get buried, there's no record of who has what, and nobody knows when it's coming back.
>
> **Who has it:** students in dorms and shared apartments, and neighbors in the same building or street. They need something for a day or a weekend, not forever.
>
> **Why it matters:** BorrowLoop is a free lending app scoped to your community. You only see items from people in your dorm or neighborhood. Every listing is checked by a community admin. Every loan has clear steps, a chat, a due-date reminder, and ratings at the end. That's what makes lending to a near-stranger feel safe."

*Slide tip:* one line per question (problem, who, why), no paragraphs on the slide.

> ⚠ The slide asks for the target user "from Mom Test research." If you have interview notes, swap in one real quote here, for example: "I bought a drill for one shelf and never used it again." Don't invent one.

---

## 3. Architecture overview (1:00–3:00)

### Aarushi (1:00–2:00): stack and data

*Show the diagram. Point at the bottom lane first.*

> "Here's the app at runtime. It's a Next.js 16 App Router app with React 19, on Vercel. Sign-in is Google only, through Auth.js. Data is in PostgreSQL through Prisma, and item photos go to Cloudinary.
>
> Two decisions shaped the data side. First, **every query is scoped to your community inside the query itself**. We never fetch a record by ID and check permissions afterwards. If you're not a member, the row simply isn't returned.
>
> Second, **we planned an AI app and shipped one with no AI calls**. Our proposal used Claude to write listings from a photo and to rank search results. On December 6 our API credits ran out. Because we'd designed the AI step to fail safe, holding a listing for an admin whenever Claude didn't answer, removing it was small: the safe path became the only path. Search now uses keywords plus a hand-written synonym table, so 'hang shelves' finds drills and levels."

### Pranav (2:00–3:00): request path, security, and where AI fits

*Trace one request left to right with the cursor.*

> "Every request goes through the same path. `proxy.ts` redirects you to sign-in, but that's only for UX. The real check happens again in every Server Action and route handler: who are you, is the input valid with Zod, and are you a member, an admin, the item owner, or a loan participant.
>
> State changes are single conditional updates. Approving a listing only works if it's still pending *and* you're an admin of that community right now. So two admins clicking at once, or an admin who was demoted, simply changes nothing.
>
> Chat polls every three seconds, which meets our five-second requirement without new infrastructure. A daily Vercel cron sends due-tomorrow reminders.
>
> *Point at the top lane.* So where do AI agents fit? At build time. Claude Code wrote most of this, inside rules we set: hooks, skills, restricted subagents, and humans doing every commit. Code then goes through a pull request and GitHub Actions before Vercel."

---

## 4. Live demo (3:00–6:30) · both

### Setup (do this before you present)

- [ ] Two browser windows side by side: **Aarushi** (lender, and admin of the demo community) on the left, **Pranav** (borrower, a normal member) on the right. Both already signed in with Google. Use separate browser profiles so the sessions don't mix.
- [ ] Confirm Aarushi's account is `ADMIN` in the demo community and Pranav's is `MEMBER`.
- [ ] Decide on one URL: the Vercel deployment or `npm run build && npm run start` locally. Don't run `npm run dev` on stage (first-load compile is slow).
- [ ] A real photo on the desktop, for example `canon-camera.jpg` (under 5 MB). Real details, not "test test test."
- [ ] A few real listings already live in the community (tent, projector, stand mixer) so search has something to filter.
- [ ] **One loan already marked Returned** between the two of you, so you can show rating without walking the whole lifecycle live.
- [ ] Clear old notifications so the counts are clean.
- [ ] **Backup video** of this exact script, recorded in advance, on the presenter laptop (not a link).
- [ ] Rehearse three times with a timer.

### Script

| Time | Who | Do | Say |
| --- | --- | --- | --- |
| 3:00 | A | Show `/communities` → open the community | "We're both signed in with Google. I'm in Fenway Neighbors, and I only ever see this community's items." |
| 3:10 | A | **List an item** → **Upload photo** (`canon-camera.jpg`) | "I'm lending my camera. The server checks it's a real JPEG or PNG by reading the file's bytes, not the extension, before anything goes to Cloudinary." |
| 3:25 | A | Fill in: *Canon EOS Rebel T7 with 18–55 mm lens*, category, condition, short description → save | "I fill in the details myself. Now it says **awaiting review**: no one else can see it yet." |
| 3:40 | P | Refresh the community page | "On my side, it isn't there. Nothing goes live without an admin." |
| 3:45 | P | Paste the admin URL `/c/<id>/admin` | "And if I try the admin page directly, I get **Access denied**. That check is on the server, not just a hidden button." |
| 3:55 | A | Open the community **admin** page → **Approve** | "As the community admin, I see the review queue, oldest first, and anything waiting over 24 hours is flagged. In a bigger community the other admins get a notification. I'll approve it." |
| 4:10 | P | Search page → type *"camera for this weekend"* → search | "Now I search in plain words. It reads 'this weekend' as dates, and each result explains why it matched and that it's free on those days." |
| 4:30 | P | Open the camera → pick dates → **Request to borrow** | "I request Saturday to Sunday. If those dates overlapped an approved loan or blocked dates, the server would refuse." |
| 4:45 | A | **My loans** → **Requests for your items** → open the camera → **Approve** | "I see Pranav's request and approve it. That reserves the dates." |
| 5:00 | P | Open the chat → send *"Can I pick it up at 10 on Saturday?"* | "Each loan has its own chat that only the two of us can open." |
| 5:10 | A | Watch the message appear (within 3 s) → reply *"10 works, front desk of Building 4"* | "It shows up within a few seconds, with no refresh." |
| 5:25 | A | **Confirm pickup** | "On the day, I confirm pickup. Return works the same way, and after the due date it shows as overdue to both of us." |
| 5:40 | P | Switch to the loan that's already **Returned** → rate 5 | "Here's a loan we finished earlier. Once it's returned, we each rate the other person once." |
| 5:55 | A | Point at "Trust score: Not enough ratings yet" | "A trust score only appears after three ratings, so one review can't make or break someone." |
| 6:10 | A | — | "That's the full loop: list, review, search, request, approve, chat, pick up, return, rate." |

If something breaks: say "let's switch to the recording," play the backup video from the same step, and keep talking over it.

---

## 5. AI workflow showcase (6:30–9:00)

### Pranav (6:30–7:45): a feature Claude built, and bugs it caught

*Screen: `.claude/` folder, then a test run.*

> "Claude Code wrote most of the implementation, using red-green-refactor. One example is loan chat, #22. Claude wrote failing tests from the issue's acceptance criteria, stopped and showed us the real output, we committed, and only then did it write the code: the message API, polling, read-only threads once a loan closes, and unread counts.
>
> We learned to make it stop at every step, and to check that a failing test fails *for the right reason*. Once it called tests 'red' when they only failed with 'Cannot find module'. That proves nothing. We had it add empty placeholder files first, and the output became real assertion failures: 26 failed, 8 passed.
>
> The best bug catch: I asked Claude to test URLs with encoded slashes like `%2F`. Eight tests failed. Those addresses could slip past our access rules, so we fixed it before it shipped.
>
> We also built tools around it. A `test-writer` subagent can only edit test files, so it can't change the code to pass its own tests. A read-only `security-reviewer` found that a chat message could, in rare cases, never be delivered. By the end we had about 1,776 automated tests, plus a separate suite against a real Postgres database."

### Aarushi (7:45–9:00): CLAUDE.md, hooks, and review

*Screen: `CLAUDE.md`, then `.claude/settings.json` hooks, then a `/review-pr` output.*

> "This is our `CLAUDE.md`. Claude reads it at the start of every session. It started as a short summary of the scaffold. It grew into the project's rules: anything not decided is marked **Needs team decision** so Claude won't build a guess, every decision is dated, only humans touch Git, and Claude never reads secret files. When we dropped the Claude API on December 6, we updated it the same day so Claude wouldn't add AI code back.
>
> Rules that only live in a document depend on Claude remembering them, so we turned the important ones into **hooks**. One blocks edits to `.env` files, migrations and lock files. One formats and lints every file Claude edits. One runs the unit tests whenever Claude finishes.
>
> For review, I built a `/review-pr` skill. It gives a short to-do list with exact file and line references. On one PR it found that the borrower was never told when a request was declined, even though every test passed.
>
> Our CI runs on GitHub Actions: lint, type-check and build on every pull request. The AI review happens before that, through `/review-pr` and the security reviewer, and a human reads and merges every PR. Running the tests in CI is our next step."

---

## 6. Close (9:00–9:30) · Aarushi

> "We set out to build an AI-powered app and shipped one that doesn't need AI. The most useful AI in this project was the one helping us build it, and it worked because we gave it clear rules about what it could and couldn't touch. Thank you, we're happy to take questions."

---

## Likely questions

| Question | Short answer |
| --- | --- |
| "Why not keep some AI in the app?" | Credits ran out on Dec 6. Keyword + synonym search is predictable, testable and free. Any AI feature now needs a team decision first. |
| "How do you stop two people booking the same dates?" | Approval rechecks overlap inside a database transaction, so two overlapping requests can't both be approved. |
| "Can admins read chats?" | No. Only the borrower and the lender. Everyone else gets 403. |
| "Is the CI running tests?" | Not yet. It runs lint, type-check and build. Tests run locally and through the Stop hook; adding them to CI is in progress (#67). |
| "What did Claude get wrong most?" | Scope: which data a piece of code was allowed to touch. Pranav caught a seed script that could delete the same users' items in other communities. |
