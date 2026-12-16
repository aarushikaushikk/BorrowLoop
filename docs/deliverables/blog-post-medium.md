<!--
MEDIUM-READY COPY of blog-post.md. This comment does not appear in the preview, so it won't be copied.

How to use it:
1. Open this file in Markdown preview (VS Code: Cmd+Shift+V), select everything, copy, and paste into a new Medium story.
2. Find the line that starts with "IMAGE HERE". Click on an empty line just above it, press "+", then the camera icon,
   and upload docs/deliverables/blog-architecture.png. Type the caption under the image, add the alt text
   (click the image, then "Alt text"), and delete the IMAGE HERE marker.
3. It's the only image, so Medium will also use it as the cover image.

Changes from blog-post.md:
- Removed "December 2026 · ~10 min read" from the byline. Medium shows the date and works out the reading time itself.
- The embedded diagram is replaced by an upload marker, because Medium can't load images from your computer.
-->

# Keeping Humans in the Loop: How Two Students Shipped BorrowLoop with Claude Code

*What we learned running an agile project with an AI coding assistant, and the hooks, skills and agents that kept it on track.*

**By Aarushi Kaushik and Pranav Sirnapalli**

---

In November we started with a simple idea: most people own a drill, a camera or a tent that sits unused most of the year, while someone two doors down buys a new one for a single weekend. What if neighbors and students could just lend these things to each other?

Four weeks and three sprints later, on December 15, we shipped **BorrowLoop** with all nine required features. We built it with **Claude Code**, an AI coding assistant that runs in the terminal. This post is about how we worked: how we ran the sprints, the rules that made Claude safe to use, the hooks, skills and agents we built around it, and the mistakes that only a human review caught.

## What BorrowLoop does

BorrowLoop is a free lending app for communities.

- You join a **community**, such as a dorm or a neighborhood, and you only see items from your own communities.
- Anyone can **lend** or **borrow**. Each community has **admins** who check new listings before other members can see them.
- A loan goes through clear steps: requested, approved, picked up, returned. You get a reminder the day before it's due, and the borrower and lender can chat about pickup.
- After a loan, the two people rate each other.

We built it with Next.js, a PostgreSQL database, Google sign-in, and Cloudinary for photos.

> **IMAGE HERE: `blog-architecture.png`** (also the cover image)
> Caption: *How BorrowLoop is built: Claude Code and human review at build time, and the Next.js app at runtime.*
> Alt text: *Diagram of the BorrowLoop pipeline in two lanes. Build time: Claude Code with CLAUDE.md and four docs, then hooks, skills, sub-agents and the Playwright and GitHub MCP servers, then human commits, a GitHub pull request with /review-pr and human review, and GitHub Actions running lint, type-check and build, which deploys to Vercel. Runtime: the browser calls Server Actions and route handlers through a sign-in redirect; those go through auth, Zod validation and access guards to a scoped data layer and PostgreSQL, and also use Cloudinary for photos and Auth.js for Google sign-in. Vercel runs a daily job for loan reminders, and chat polls every 3 seconds.*

## How we ran the project: three short sprints

We ran a light version of Scrum. We were both product owners, Aarushi was Scrum Master, and the work was split into three sprints:

- **Sprint 1 (Nov 19–30):** Google sign-in and community membership, listing an item with a photo, and blocking dates when an item isn't available.
- **Sprint 2 (Dec 1–7):** search, loan requests, and the loan lifecycle.
- **Sprint 3 (Dec 8–15):** ratings, moderation and loan chat.

A few habits kept this working:

- **Every user story became a GitHub issue,** and the issue's acceptance criteria were the source of truth. Claude wrote tests from those criteria, not from its own idea of the feature.
- **Ownership by area, not by task.** Aarushi owned the database schema, photos and listings. Pranav owned sign-in, CI and availability. Stories that touched the same files stayed with one person, so we rarely stepped on each other.
- **Async standups and a retro every sprint.** We wrote standups from what actually happened on GitHub (PRs opened, merged and blocked), and each retro ended with owners and action items for the next sprint.
- **Decisions written down with a date.** Features changed as we learned more. For example, we settled how notifications are delivered (in-app only) and how the trust score works (the average rating, shown once someone has three). Each one went into a decision log before anyone wrote code for it.
- **CI from day two.** In a previous project's retro, we had written "set up the CI/CD pipeline at the start." This time we did: the automated checks were running within the first two days.

Things didn't always go to plan, and that's what the sprints were for. In Sprint 2, homework deliverables took priority and the three borrowing stories slipped. We moved them to the top of Sprint 3 and cleared them first. It helped that we had built some pieces to be reused. The notification system, for example, was built once and then used for listing review, declined loans, due-date reminders and "wanted" posts from borrowers.

## Lesson 1: Write the rules down before writing code

The most useful thing we did happened before we wrote any features. We wrote down the project's rules in a file called `CLAUDE.md`, which Claude Code reads at the start of every session. It linked to four longer documents: product requirements, architecture, testing and security.

A few rules made a big difference:

- **Mark what isn't decided yet.** Anything the team hadn't agreed on was labelled "⚠ Needs team decision," and Claude was told not to build those things. This stopped it from turning a guess into code.
- **Only humans touch Git.** Claude could look at our code history, but it could never commit, push or merge. That sounds slow, but it meant a person read every change before it was saved.
- **Never read the secrets file.** Claude never saw our passwords or keys. When it needed to change the database, it gave us the command and we ran it ourselves.
- **Read the docs first.** The version of Next.js we used is newer than what Claude learned in training. So we told it to read the official docs that come with the project before using any feature. This prevented a lot of confident but outdated code.

## Lesson 2: Testing with an AI needs extra rules

We used **test-driven development (TDD)** for most features. You write a test that fails first ("red"), then write just enough code to make it pass ("green"), then clean up ("refactor"). By the end, the project had **1,776 automated tests**, plus a separate set that runs against a real test database.

Doing TDD with an AI taught us three rules.

**1. Stop after every step.** After each step, Claude had to stop, show us the real test output, and wait for us to save the work. Otherwise it would do all three steps, plus extra changes, in one go.

**2. A failing test has to fail for the right reason.** In one case, Claude said the tests were "red," but they only failed because the file they were testing didn't exist yet. That proves nothing. We made it add empty placeholder files first, so the tests ran and failed on real checks. The output changed from "Cannot find module" to `26 failed | 8 passed`. That's a real red.

**3. Keep the database tests separate.** Claude once counted the database tests in its "unit test" totals, so the numbers we were checking didn't mean what we thought. We split them in two. Claude can run the quick tests freely, and only a human runs the database tests. Those database tests also caught a real bug. Two test files used the same dates, interfered with each other when they ran at the same time, and crashed. Fake test data would never have shown that.

## Lesson 3: Turn repeated rules into hooks

Some rules we found ourselves repeating in every session. We turned three of them into **hooks**: small scripts that Claude Code runs automatically at set moments.

- **Before Claude edits a file**, a hook refuses any edit to secret files, database migrations or lock files. If the hook itself breaks, it refuses the edit rather than letting it through.
- **After Claude edits a file**, a hook formats that one file and runs the linter on it. Anything the linter can't fix automatically goes straight back to Claude, so it fixes its own mess before we see it.
- **When Claude finishes**, a hook runs the unit tests and shows a summary if any fail. It only reports and never blocks, because in TDD the "red" step is *supposed* to stop with failing tests.

Hooks don't replace review, but they meant we stopped spending review time on formatting and on "did you run the tests?"

## Lesson 4: Build skills, and improve them like code

**Skills** are saved instructions for tasks you do again and again. We built four, and we treated them like code: each one was run on a real task, and what went wrong became version 2. Every skill has a changelog that records what changed and the evidence behind it.

- **`/add-feature`** (Pranav) turns a GitHub issue's acceptance criteria into red-green-refactor steps, stopping for a human commit at each one. Its first real run, on the availability feature, took nine checkpoints and eight commits. Version 2 cut the back-and-forth: planning and intake share one stop, and there's no forced "refactor" commit when nothing needs refactoring.
- **`/debug-ci`** (Pranav) reads a failed GitHub Actions run and reports the root cause without fixing anything. Its first run traced a failure to two entries missing from the lock file. Version 2 also checks whether a later CI run actually confirmed the fix, instead of assuming it did.
- **`/security-audit`** (Pranav) checks the code against our security requirements and the OWASP Top 10, reading only and never changing files.
- **`/review-pr`** (Aarushi) reviews a teammate's pull request from a fresh Claude session that didn't write it. Version 1 ran to about 120 lines, repeated its findings, and even had a footer claiming the review had already been posted. Version 2 is capped at 40 lines and ends with a checklist for the developer: each item gives the fix, the exact file and line, and what "done" looks like.

These skills found real problems. The review skill found that a "notify the borrower" feature didn't actually send anything, even though all the tests passed. It was fixed before release.

## Lesson 5: Give the AI tools, and limit what each one can do

- **MCP servers** connect Claude to other tools. We connected it to GitHub, to our database through a read-only account, and to a real web browser. With the browser, Claude walked through the app like a user would: it uploaded a test image, submitted a listing, and approved it as an admin. All 15 checks passed.
- **Sub-agents** are helper AIs with limited permissions. One reviews security and can only read files. The other writes tests and is blocked from editing anything except test files, so it can't cheat by changing the code to make its own tests pass.
- **Git worktrees** let us work on two features at the same time in separate folders, each with its own Claude session.

The security sub-agent found that a chat message could, in rare cases, never be delivered. That was fixed before release too.

## Lesson 6: Keep the tricky parts small and testable

Two features show what we mean.

**Listing review.** Every new listing waits for a community admin before other members can see it. The tricky part is making sure only the right admin can approve or reject it. Two admins might click at the same time, or someone might lose admin rights while the page is open. We handled all of this with one database update that only works if every condition is true at that moment:

```ts
// Only change the listing if it is still waiting for review
// AND the person clicking is an admin of this community right now.
const { count } = await tx.item.updateMany({
  where: {
    id: itemId,
    communityId,
    status: "PENDING_REVIEW",
    community: { memberships: { some: { userId: user.id, role: "ADMIN" } } },
  },
  data, // approved or rejected
});
if (count === 0) return "not_found"; // someone else already decided, or not allowed
```

If anything isn't right, the update simply changes nothing.

**Search.** We wanted borrowers to type what they need in their own words, like "something to hang shelves this Saturday." So we wrote a small list of common needs and the items that help with them:

```ts
{ phrase: "hang shelves", words: ["drill", "stud finder", "level", "screwdriver", "wall anchors"] },
{ phrase: "movie night",  words: ["projector", "screen", "speaker"] },
```

The search reads dates like "this Saturday" from the text, expands your words using this list, and only shows items that are free on those dates. Each result explains why it matched, such as `Title matches "drill" (for "hang shelves") · Free Dec 19`. It's predictable, easy to test and free to run.

## Lesson 7: The AI is good at code and weaker at "what should this touch?"

Here are a few real mistakes from our logs, and who caught them.

- **A script that could delete other people's data.** Our script for loading test data deleted old items by owner, with no limit on which community they belonged to. Neither Aarushi nor Claude noticed. Pranav caught it in code review: running it again could delete the same users' items in other communities. The fixed version never deletes anything.
- **A "forbidden" page that wasn't.** Non-admins should get a "403 Forbidden" error on admin pages. Claude's plan used a built-in Next.js feature for this, but it didn't work for our pages. Claude later admitted it had been wrong. Pranav moved the check to run before the page loads, and confirmed the right error codes.
- **A sneaky web address.** Pranav asked Claude to test addresses with encoded slashes like `%2F`. Eight tests failed: those addresses could get past the access rules. In his words: "This was one of the clearest times my review changed the code."

We noticed a pattern. Claude was fast and usually right about *how* to write code. It was less reliable about **scope**: which data a piece of code was allowed to change, or what state our code history was in. The human checks that mattered most were about scope.

## What didn't go well

- **Sprint 2 slipped.** Homework deliverables took priority, so the three borrowing stories moved into the final sprint. We cleared them first, but it made the last week crowded.
- **Our task board fell behind.** Tasks still showed "in review" after they were finished. Project tracking needs the same care as code.
- **We planned more than we built.** We planned a full automated pipeline that tests and deploys every change. What runs today checks code style, types and the build, but not the tests. The optional pickup-map feature didn't happen.

## What we'd tell the next team

1. Write your project rules down before you start, and clearly mark what isn't decided yet.
2. When a decision is made, write it down with a date before anyone builds it.
3. Keep saving and merging code in human hands. It's the easiest review step you can add.
4. Make sure a failing test fails for the right reason.
5. Turn the rules you keep repeating into hooks and skills, and improve them after every real run.
6. When reviewing AI-written code, ask "what is this allowed to change?", not just "does it work?"

We started with a simple idea and three short sprints. What made the difference wasn't how much code Claude could write, but the structure around it: clear rules, small automatic checks, skills we kept improving, and two people who reviewed every change.

---

*BorrowLoop was built for an AI-assisted software engineering course. Source code: [github.com/aarushikaushikk/BorrowLoop](https://github.com/aarushikaushikk/BorrowLoop).*

*AI disclosure: this post was drafted with Claude Code from our code, documents and session logs, then edited by both of us.*
