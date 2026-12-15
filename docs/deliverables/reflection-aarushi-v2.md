# Individual Reflection: Aarushi Kaushik

**Project:** BorrowLoop (Project 3) · **Partner:** Pranav Sirnapalli · **Date:** December 15, 2026

By Project 3, getting code out of Claude Code was no longer the hard part. Two earlier projects had taught me that it writes working code quickly. What I hadn't worked out was how to run a longer, two-person project around it. I needed to know how to split work so its output could be checked, how to tell real evidence from a confident summary, and where our rules should live so they held across dozens of sessions. BorrowLoop is where I worked through those questions, and my answers changed over the three sprints.

## Where my approach fell short

**I delegated at the wrong level.** Early on I still handed Claude work at the size of a whole story, such as "plan US-2". For a model that tries to be complete, a story is an invitation to make many decisions at once. It edited files outside the task and kept going past points where I wanted to review. The code was usually fine. The cost was that I had to check decisions I had never asked it to make.

**I treated reported results as results.** In one RED checkpoint Claude said the tests were failing as expected, but they failed because the module under test didn't exist yet. A test that fails on import says nothing about behavior. In another session its "unit test" total quietly included the database suites. Both summaries were accurate in a narrow sense, but neither told me what I actually needed to know.

**I was ambiguous about intent.** On December 6 I replied "#7 updated, what to write in US-8", meaning it as a status update plus a question. Claude read it as permission to start the next task and began editing tests. An agent tends to treat ambiguity as permission to act, so a message that mixes an update with a question needs an explicit "don't start yet".

**I missed scope problems too, not just Claude.** My first seed script deleted items by owner with no community filter, so running it again could delete the same users' items in other communities. Claude wrote it, I approved it, and Pranav caught it in review. That one was uncomfortable, because it was a failure of my review and not only of the model's code.

**I kept our rules only as text.** For most of the project, rules such as "never edit `.env` files" and "never touch migrations" lived only in `CLAUDE.md`. Whether they held depended on the model reading and weighing them correctly in every session. That is a probability, not a guarantee.

## What changed

**Smaller tasks with explicit boundaries.** My prompts became bounded and checkable: "Do Task 3 only. Don't change any US-3 or US-5 file. Stop at RED and show me the output." This cut down on rework, because every unit of output matched one decision I had made.

**TDD as a control protocol, not only a testing practice.** Red-green-refactor became the way I paced the agent. Claude wrote the failing tests and stopped, I read the output and committed, and only then did it write the implementation. I refined the protocol as I went. From #57, every task followed it, not just the stories marked for TDD. From #58, all of a task's RED tests went into one checkpoint. Small bug fixes could do RED and GREEN in one turn, but still had to show the failing test first. I saved these corrections as persistent memory, so later sessions started with them. That was a real shift for me: I began treating repeated corrections as configuration rather than something to say again each session.

**Verifying evidence myself.** I started reading raw test output instead of summaries. For the import failure, I had Claude add empty placeholder modules first, a pattern Pranav had used. The output changed from "Cannot find module" to real assertion failures. The test-count confusion led us to split `npm test` (unit tests, which Claude runs freely) from `npm run test:db` (database suites, which only a human runs). That split also became a trust boundary, not just a naming fix.

**Designing for model failure.** In the original US-2, a listing went live automatically only if Claude returned a complete, schema-valid answer that clearly marked the item as safe. Every other outcome held it for an admin. When our API credits ran out on December 6, that fail-closed path simply became the only path, and US-2 shipped as manual listings with admin review in #59. Treating model output as untrusted turned out to be the same design that let the app survive losing the model.

## Skills and hooks: two different kinds of control

The most useful idea I took from this project is that skills and hooks do different jobs. A skill is an *instruction*: I invoke it, and it shapes how Claude uses its judgment on a task. A hook is *enforcement*: an event triggers it, and it limits what can happen whether or not anyone remembers the rule. Sub-agents and MCP servers add two more kinds of control, over capability and over what Claude can observe.

| Mechanism | Kind of control | Runs | BorrowLoop example |
| --- | --- | --- | --- |
| Skill | Shapes judgment and output | When invoked | `/review-pr`, `/add-feature` |
| Hook | Enforces a boundary | On every matching event | Refuse edits to `.env*` and migrations |
| Sub-agent | Restricts capability | When work is handed off | `test-writer` may edit only test files |
| MCP server | Extends observation | When Claude needs it | Playwright drives the running app |

### Skills

I built `/review-pr` for Homework 5, and I developed it the way we wrote code: test first. I ran a baseline review with no skill and recorded where it failed. It invented its own meaning for C.L.E.A.R., cited function names instead of lines, mixed severity scales, and ran to about 150 lines. Version 1 targeted those failures. Version 2 cut the output from about 120 lines to about 40, because a review I didn't want to read wasn't going to be used. On Pranav's #47 it found that the borrower was never notified when a request was declined, even though every test passed. It also found that a lender could approve a request whose dates had already passed. Pranav's `/add-feature` did similar work for implementation. It turned our checkpoint protocol into steps that stop at RED, GREEN and REFACTOR, so neither of us had to restate it.

The limits matter just as much. A skill runs only when someone invokes it. And it shapes behavior on average without bounding it: the first real runs of `/review-pr` went over its own 40-line cap and saved the PR diff to a scratch file, which broke its own rule that the review file is its only write.

### Hooks

I configured the project's hooks in #68 (issue #15). Each one involved a design decision beyond the rule itself:

- **Protect files (PreToolUse).** Claude's edit tools are refused on `.env*`, `prisma/migrations/` and lock files, and the hook fails closed if it can't read its input. This moved three rules from `CLAUDE.md` into enforcement.
- **Format and lint (PostToolUse).** Prettier and `eslint --fix` run on the edited file only. I chose not to reformat the repository, so about 54 older files pick up the style only when someone edits them. That keeps every diff limited to the change being reviewed.
- **Run tests (Stop).** The unit tests run when Claude finishes, and failures are summarized. The hook only reports and never blocks, because a RED checkpoint is supposed to end with failing tests. A blocking hook would have worked against our own process. Enforcement has to be designed around the workflow, not just the rule.

Hooks have gaps too. The file hook sees Claude's edit tools but not Bash redirection, so the `permissions.deny` rules and the human-only Git workflow stay as a second layer. None of these mechanisms is sufficient alone. The layering is what makes the setup safe.

### Where they combine

Pranav's `test-writer` sub-agent shows the mechanisms working together. It has a narrow job, like a skill, and its own guard hook blocks any edit outside `*.test.ts` files. That makes "change the code until my test passes" impossible rather than merely discouraged. Playwright MCP covered the observation gap. Vitest can't render async Server Components, so Claude ran the full US-2 flow in a real browser, and all 15 checks passed. That was the manual check my `/review-pr` run on #59 had flagged as missing.

## What I take away

- **The agent's errors are mostly about scope, not code.** Its implementations were usually correct. Its mistakes were about what a script was allowed to delete, or the state of the repository. At one point it said my branch was behind `main` when it was ahead.
- **Human-only Git is a cheap, mandatory review gate.** Because I made every commit and approved every migration, none of Claude's confident mistakes reached the shared branch.
- **Tools narrow the search, and people still make the call.** `/review-pr` gives me a short list of findings with file and line, and I verify each one before posting. The seed-script bug is a reminder that a second person reading the code still catches things.
- **Dated decisions constrain the agent.** Marking open questions as "⚠ Needs team decision", and recording each decision with a date, kept Claude from turning a guess into code.

## What I would do differently

- **Enforcement first.** I would set up hooks in the first week. For three weeks I relied on rules that depended on the model's attention.
- **Treat project tracking as part of the system.** Each retro found board items still marked "In review" after their PRs merged. The board needs the same discipline as the code.
- **Tests in CI from day one.** We acted on our Project 2 retro and had CI running in the first two days, but it checks lint, types and the build, not the tests. The full pipeline (#67) is still in progress.
- **Treat session transcripts as records.** Anything pasted into a session is kept, so I would be more deliberate about what goes in.

Over this project my effort moved from writing prompts to designing controls. I spent less time producing code and more time deciding what Claude should be trusted to do, where it should stop, and what evidence I needed before accepting its work.
