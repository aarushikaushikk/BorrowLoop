# We Planned an AI App, Built It With an AI, and Shipped It With No AI Inside

*How two students built a lending app in three sprints with Claude Code, and why removing the app's AI feature halfway through turned out fine.*

**By Aarushi Kaushik and Pranav Sirnapalli** · December 2026 · ~9 min read

---

In November, our project proposal described BorrowLoop as an "AI-powered community lending app." You would take a photo of something you wanted to lend, and Claude would write the listing for you. You would type "something to hang shelves this Saturday," and Claude would find you a drill that was free that day.

On December 6, our API credits ran out, and we took Claude out of the app completely.

We still shipped on December 15 with all nine required features. The only AI left in the project was the one that helped us write it: **Claude Code**, an AI coding assistant that runs in the terminal. This post is about what we learned working with it: the rules that made it safe to use, the mistakes it made, and why losing the AI feature was a small change instead of a disaster.

## What BorrowLoop does

Most people own a drill, a camera or a tent that sits unused most of the year. Meanwhile, someone two doors down buys a new one for a single weekend. BorrowLoop lets neighbors and students lend these things to each other for free.

- You join a **community**, such as a dorm or a neighborhood, and you only see items from your own communities.
- Anyone can **lend** or **borrow**. Each community has **admins** who check new listings.
- A loan goes through clear steps: requested, approved, picked up, returned. You get a reminder the day before it's due.
- After a loan, the two people rate each other.

We built it with Next.js, a PostgreSQL database, Google sign-in, and Cloudinary for photos.

## Lesson 1: Write the rules down before writing code

The most useful thing we did happened before we wrote any features. We wrote down the project's rules in a file called `CLAUDE.md`, which Claude Code reads at the start of every session. It linked to four longer documents: product requirements, architecture, testing and security.

A few rules made a big difference:

- **Mark what isn't decided yet.** Anything the team hadn't agreed on was labelled "⚠ Needs team decision," and Claude was told not to build those things. This stopped it from turning a guess into code. When we did decide something, we wrote it down with a date.
- **Only humans touch Git.** Claude could look at our code history, but it could never commit, push or merge. That sounds slow, but it meant a person read every change before it was saved.
- **Never read the secrets file.** Claude never saw our passwords or keys. When it needed to change the database, it gave us the command and we ran it ourselves.
- **Read the docs first.** The version of Next.js we used is newer than what Claude learned in training. So we told it to read the official docs that come with the project before using any feature. This prevented a lot of confident but outdated code.

Later we turned some of these rules into **hooks**: small scripts that run automatically. One blocks Claude from editing secret files. One tidies every file Claude changes. One runs the tests when Claude finishes and tells us if anything broke.

## Lesson 2: Testing with an AI needs extra rules

We used **test-driven development (TDD)** for most features. You write a test that fails first ("red"), then write just enough code to make it pass ("green"), then clean up ("refactor"). By the end, the project had **1,776 automated tests**, plus a separate set that runs against a real test database.

Doing TDD with an AI taught us three rules.

**1. Stop after every step.** After each step, Claude had to stop, show us the real test output, and wait for us to save the work. Otherwise it would do all three steps, plus extra changes, in one go.

**2. A failing test has to fail for the right reason.** In one case, Claude said the tests were "red," but they only failed because the file they were testing didn't exist yet. That proves nothing. We made it add empty placeholder files first, so the tests ran and failed on real checks. The output changed from "Cannot find module" to `26 failed | 8 passed`. That's a real red.

**3. Keep the database tests separate.** Claude once counted the database tests in its "unit test" totals, so the numbers we were checking didn't mean what we thought. We split them in two. Claude can run the quick tests freely, and only a human runs the database tests. Those database tests also caught a real bug. Two test files used the same dates, interfered with each other when they ran at the same time, and crashed. Fake test data would never have shown that.

## Lesson 3: Design every AI call to expect failure

Before December 6, our listing feature really did use Claude. When you uploaded a photo, our server sent it to Claude and asked for a title, a description, a category, the item's condition, and whether the item was banned (like a weapon or drugs).

We treated Claude's answer as something that could go wrong at any time. Our rules were:

- If Claude takes longer than 10 seconds, give up.
- If the answer is broken, incomplete or a refusal, don't trust it.
- If there's no clear "this item is safe" answer, don't assume it's safe.
- Ignore any text written inside the photo, so a sign saying "this is approved" can't trick it.

In every one of those cases, the listing wasn't published. It waited for an admin to check it. A listing only went live automatically if Claude gave a complete answer and clearly said the item was fine. This is called **failing closed**: when something goes wrong, you pick the safe option.

Then the credits ran out. Aarushi's first planning note for the change summed it up:

> "Our code already holds listings as PENDING_REVIEW when the Claude check doesn't run, so the change is mostly removing the Claude call from the upload step."

**Because the app already had a safe answer for "Claude didn't respond," removing Claude was easy.** The safe path became the only path. Now every new listing waits for an admin, and nothing is ever published automatically. We also added a check that blocks anyone from adding AI code back by accident.

### Replacing the AI with simple, testable code

**Listing review.** An admin now approves or rejects each new listing. The tricky part is making sure only the right admin can do it. Two admins might click at the same time, or someone might lose admin rights while the page is open. We handled all of this with one database update that only works if every condition is true at that moment:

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

**Search.** Instead of Claude reading "something to hang shelves this Saturday," we wrote a small list of common needs and the items that help with them:

```ts
{ phrase: "hang shelves", words: ["drill", "stud finder", "level", "screwdriver", "wall anchors"] },
{ phrase: "movie night",  words: ["projector", "screen", "speaker"] },
```

The search reads dates like "this Saturday" from the text, expands your words using this list, and only shows items that are free on those dates. Each result explains why it matched, such as `Title matches "drill" (for "hang shelves") · Free Dec 19`. It's less clever than AI, but it's predictable, easy to test and free to run.

## Lesson 4: Build tools that make the AI a better teammate

As the project went on, we built tools around Claude Code to fix problems we kept running into.

- **Skills** are saved instructions for repeated tasks. Pranav built one that turns a feature's requirements into the red-green-refactor steps, one for security checks, and one for figuring out why our automated build failed. Aarushi built `/review-pr`, which reviews a teammate's pull request and gives a short to-do list with exact file locations. We improved each skill after using it for real. For example, the first version of the review skill wrote far too much, so the second version is capped at about 40 lines.
- **MCP servers** connect Claude to other tools. We connected it to GitHub, to our database with read-only access, and to a real web browser. With the browser, Claude walked through the app like a user would: it uploaded a fake image, submitted a listing, and approved it as an admin. All 15 checks passed.
- **Sub-agents** are helper AIs with limited permissions. One reviews security and can only read files. The other writes tests and is blocked from editing anything except test files, so it can't cheat by changing the code to make its own tests pass.
- **Git worktrees** let us work on two features at the same time in separate folders, each with its own Claude session.

These tools found real problems. The review skill found that a "notify the borrower" feature didn't actually send anything, even though all the tests passed. The security helper found that a chat message could, in rare cases, never be delivered. Both were fixed before release.

## Lesson 5: The AI is good at code and weaker at "what should this touch?"

Here are a few real mistakes from our logs, and who caught them.

- **A script that could delete other people's data.** Our script for loading test data deleted old items by owner, with no limit on which community they belonged to. Neither Aarushi nor Claude noticed. Pranav caught it in code review: running it again could delete the same users' items in other communities. The fixed version never deletes anything.
- **A "forbidden" page that wasn't.** Non-admins should get a "403 Forbidden" error on admin pages. Claude's plan used a built-in Next.js feature for this, but it didn't work for our pages. Claude later admitted it had been wrong. Pranav moved the check to run before the page loads, and confirmed the right error codes.
- **A sneaky web address.** Pranav asked Claude to test addresses with encoded slashes like `%2F`. Eight tests failed: those addresses could get past the access rules. In his words: "This was one of the clearest times my review changed the code."
We noticed a pattern. Claude was fast and usually right about *how* to write code. It was less reliable about **scope**: which data a piece of code was allowed to change, or what state our code history was in. The human checks that mattered most were about scope.

## What didn't go well

- **Losing the AI cost us a sprint.** Redesigning features and finishing other homework pushed three planned features into the final week.
- **Our task board fell behind.** Tasks still showed "in review" after they were finished. Project tracking needs the same care as code.
- **We planned more than we built.** We planned a full automated pipeline that tests and deploys every change. What runs today checks code style, types and the build, but not the tests. The optional map feature and an AI assistant feature didn't happen.

## What we'd tell the next team

1. Write your project rules down before you start, and clearly mark what isn't decided yet.
2. Keep saving and merging code in human hands. It's the easiest review step you can add.
3. Make sure a failing test fails for the right reason.
4. Turn the rules you keep repeating into automatic checks.
5. Build every AI feature so it fails safely. Then losing the AI is a small change, not a rewrite.
6. When reviewing AI-written code, ask "what is this allowed to change?", not just "does it work?"

We set out to build an AI-powered app and ended up with one that doesn't need AI. We don't see that as a failure. The most useful AI in this project was the one helping us write code, and it was useful because we gave it clear rules about what it could and couldn't do.

---

*BorrowLoop was built for an AI-assisted software engineering course. Source code: [github.com/aarushikaushikk/BorrowLoop](https://github.com/aarushikaushikk/BorrowLoop).*

*AI disclosure: this post was drafted with Claude Code from our code, documents and session logs, then edited by both of us.*
