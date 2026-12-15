# Individual Reflection: Aarushi Kaushik

**Project:** BorrowLoop (Project 3) · **Partner:** Pranav Sirnapalli · **Date:** December 15, 2026

At the start of this project, I used Claude Code like a search engine that could also write code. I asked short questions like "what is Prisma?" and "plan US-2" and accepted most of what came back. By the end, I was treating it more like a fast junior teammate: very capable, but someone whose work I had to direct clearly and check carefully.

The biggest change was in how I wrote prompts. My early prompts were vague, so Claude did too much at once, touching files I hadn't asked about or moving ahead to the next step on its own. I learned to give it one task at a time, name the files it should not touch, and tell it exactly where to stop. "Do Task 3 only. Don't change any US-3 or US-5 file. Stop at RED and show me the output." This saved time overall, because I rarely had to undo anything.

Test-driven development with an AI also taught me to question results, not just read them. Once, Claude reported that my tests were failing at the "red" stage, but they were only failing because the code file didn't exist yet. That doesn't prove the tests check anything. I asked it to add empty placeholder files first, following a pattern Pranav had used earlier, so the tests failed for the right reason. Another time I noticed its test counts had quietly included the database tests, which led us to split the two. I now read test output myself instead of trusting a summary of it.

Keeping control in human hands mattered more than I expected. Our rule was that Claude never runs Git commands or database changes. A few times Claude was confidently wrong. It said my branch was behind main when it was actually ahead, and it started a task when I had only asked a question. Because I was the one committing and approving every database migration, none of these mistakes caused damage.

Working with Pranav showed me the value of real code review. My first script for loading test data could have deleted items from other communities. Claude and I both missed it, and Pranav caught it. That's why I built the `/review-pr` skill. It doesn't replace reading code. It gives me a short list of possible problems with file and line, which I check myself before posting any comments. On one of Pranav's pull requests, it found a notification that never actually sent, even though all the tests passed.

I also picked up new tools: Playwright to test features in a real browser, hooks that enforce rules automatically, and Git worktrees to build two features in parallel.

If I did this again, I would set up hooks and browser testing in the first week instead of the last. I'd keep our task board updated as pull requests merged. I'd also be more careful about what I paste into a chat session, since it gets saved.
