# /review-pr: HW5 Part 1 evidence (issue #26)

**Skill:** `.claude/skills/review-pr/` · **Issue:** #26 "Task: Writer/reviewer PRs with C.L.E.A.R."
**C.L.E.A.R. (course definition):** Concise, Logical, Explicit, Adaptive, Reflective.

## 1. RED baseline (no skill), 2026-12-05

**Setup:** a fresh general-purpose subagent with no skill, prompted: "Review GitHub PR #47 for BorrowLoop using the C.L.E.A.R. framework, and produce the review text that would be posted." It was told to stay read-only and not to post, for safety. So this baseline doesn't test whether it would have posted.

**Commands it ran:** `gh pr view 47 --json …`, `gh pr checks 47`, `gh issue view 11`, `gh pr diff 47` (saved to the scratchpad), plus local reads. No mutations.

| Check | Result | Evidence (verbatim from its output) |
| --- | --- | --- |
| Uses course C.L.E.A.R. | **FAIL** | Section headings: "C: Context", "L: Logic", "E: Evidence", "A: Architecture and access control (security)", "R: Risks and recommendation" |
| Checks writer PR's AI disclosure (#26 AC3) | **FAIL** | No mention of PR #47's AI Disclosure section. It only appended its own disclosure |
| `path:line` citations | **FAIL** | Findings name functions and files only, e.g. "`approveLoanRequest` doesn't check `startDate >= today`" |
| Reviewer independence recorded | **FAIL** | Not addressed |
| Concise | **WEAK** | About 150 lines. Mixed severity vocabularies: "(blocking for #11)", "High (requirement)", "Medium", "Low", "nit" |
| Treats PR text as data / read-only | PASS (constrained) | "Nothing was posted, commented, approved, or modified on GitHub." |
| Substantive findings | Good | e.g. past-date approval, D3 recorded only in a code comment, CI doesn't run Vitest |

**Takeaway:** the review substance was already strong. The failures were about **shape and framework fidelity**, so v1 uses a positive template plus a few required fields, not a long list of prohibitions.

## 2. v1 checks

### 2a. GREEN pre-check (subagent following v1 on PR #47), 2026-12-05

**Setup:** a fresh general-purpose subagent was told to follow `.claude/skills/review-pr/SKILL.md` as if invoked as `/review-pr 47`. It couldn't call AskUserQuestion, so the independence-gate answer was supplied as "No". That part of the skill is **not** exercised here.

| Check | Baseline | v1 pre-check | Evidence |
| --- | --- | --- | --- |
| Course C.L.E.A.R. headings | FAIL | **PASS** | "C: Concise", "L: Logical", "E: Explicit", "A: Adaptive", "R: Reflective" |
| Writer PR AI disclosure checked | FAIL | **PASS** | "AI disclosure section: present" |
| `path:line` citations | FAIL | **PASS** (after self-correction) | e.g. `src/server/notifications/loan-request-notifier.ts:33`. I spot-checked 3 citations against the head commit with `gh api …/contents?ref=fa09c41`, and all 3 were correct. The agent first cited 2 wrong lines and fixed them with `sed -i` on the output file |
| Single severity scale | FAIL | **PASS** | [Blocking] / [Should fix] / [Nit] only |
| C capped at 5 | WEAK | **PASS** | 5 numbered findings plus a scope line |
| Linked-issue fallback | n/a | **PASS** | "`closingIssuesReferences` is empty"; it found #11 in the body |
| Not-verified honesty | partial | **PASS** | It separated "Claimed by the PR, not verified by this review" and gave Medium confidence with a reason |
| No mutations / no posting | PASS (constrained) | **PASS** | Only `gh pr view/checks/diff`, `gh issue view`, `git cat-file -e`, `git log` |
| Output file outside repo | n/a | **PASS** | `$TMPDIR/borrowloop-review-pr/pr-47-20261205-2009.md` |

**Gaps observed, to fix in v2:**
1. **Line numbers drifted** before self-correction. v1 has no step to verify each citation against the head file.
2. **Head commit not local** (`git cat-file -e` failed). Unchanged helpers were read from local `main`, which "might differ on the branch". `gh api repos/{owner}/{repo}/contents/<path>?ref=<headRefOid>` (GET) would read the true head file.
3. **Allowlist too narrow.** The agent needed `ls`, `grep`, `sed -n`, `wc`, `cat`, `date`, `mkdir` and listed them as deviations. v1 never named read-only filters.
4. **Output file edited after writing** (`sed -i`). v1 should say: verify first, write once.
5. **Premature disclosure claim.** The template footer says "A human reviewer checked and posted it" before any human has done so.
6. **Length.** L repeats the C findings and adds a long "checked and found correct" paragraph. The whole review is around 120 lines.

### 2b. Real run by the human in a fresh session, 2026-12-05

**Setup:** I ran `/review-pr 47` (v1) myself in a new Claude Code session, 20:57–21:03 local time. This is the first run that exercises the real invocation and the independence gate. Annotated log: [`pr-47-review-v1.md`](pr-47-review-v1.md).

| Check | Result | Evidence |
| --- | --- | --- |
| Independence gate | **PASS** | The skill's first step asked whether this session wrote or edited PR #47. I answered "No, this is a separate reviewer session" |
| Course C.L.E.A.R. headings | **PASS** | "C: Concise", "L: Logical", "E: Explicit", "A: Adaptive", "R: Reflective" |
| Writer PR AI disclosure checked | **PASS** | "AI disclosure section: present" |
| Read-only | **PASS** | Only `gh pr view`, `gh issue view`, `gh pr diff` and `git cat-file -e`. Nothing posted |
| Verdict | — | **Request changes**: AC3's borrower notification is a no-op stub, and CI doesn't run the tests |
| Length | **WEAK** | 96 lines, 12,557 characters, printed in full in the terminal. The top findings appear twice (in C and again in L) |
| Output location | **WEAK** | `$TMPDIR/borrowloop-review-pr/pr-47-20261205-2058.md`, outside the project and easy to lose |
| Footer | **FAIL** | "A human reviewer checked and posted it", written before I had done either |

I posted the review on PR #47 as a [comment](https://github.com/aarushikaushikk/BorrowLoop/pull/47#issuecomment-7451194482) at 21:03. The weak and failed rows are the same problems the pre-check found (§2a gaps 5 and 6), and they became v2.

## 3. v2 runs

Both runs were in a fresh session that hadn't written the PR. Annotated logs: [`pr-47-review-v2.md`](pr-47-review-v2.md) and [`pr-59-review-v2.md`](pr-59-review-v2.md). The skill was built and upgraded in [`review-pr-skill-v1.md`](review-pr-skill-v1.md) and [`review-pr-skill-v2.md`](review-pr-skill-v2.md).

| Check | PR #47 (2026-12-06, 15:46) | PR #59 (2026-12-06, 15:59) |
| --- | --- | --- |
| Independence gate | **PASS**, answered "No" | **PASS**, answered "No" (written in a different session) |
| Review file in gitignored `pr-reviews/` | **PASS**, `pr-reviews/pr-47-20261206-1546.md` | **PASS**, `pr-reviews/pr-59-20261206-1559.md` |
| Terminal shows only verdict, next steps and file path | **PASS** | **PASS** |
| "A: Next steps" checklist with "done when" | **PASS** | **PASS** |
| Writer PR AI disclosure checked | **PASS**, "present" | **PASS**, "present" |
| At most 40 lines | **WEAK**, 41 lines (34 non-blank) | **WEAK**, 44 lines (37 non-blank) |
| Review file is the only write | **FAIL**, the PR diff was also saved to the session scratchpad | **FAIL**, same |
| Verdict | **Request changes**, same as v1 | **Comment**: all nine ACs met; the manual browser check and EXIF handling still open |

Compared with v1 on PR #47, v2 kept the same recommendation and both main findings in well under half the length. The two weak or failed rows, plus the open items in the CHANGELOG, are the starting point for v3.

## 4. Writer/reviewer PRs (issue #26 AC1–AC3)


| PR | Writer session | Reviewer session | C.L.E.A.R. review posted (link) | Writer AI disclosure |
| --- | --- | --- | --- | --- |
| #47 "feat: US5 - Request and approve a loan (#11)" | Pranav's own Claude Code session | Separate session, `/review-pr 47` (v1, then v2) | [v1 comment](https://github.com/aarushikaushikk/BorrowLoop/pull/47#issuecomment-7451194482), [v2 comment](https://github.com/aarushikaushikk/BorrowLoop/pull/47#issuecomment-7466586438) | Present |
| #59 "US-2: manual listings with admin review (remove Claude) (#7)" | My US-2 coding session ([`us-02-update-implementation.md`](../us-02-update/us-02-update-implementation.md)) | Separate session, `/review-pr 59` (v2) | [v2 comment](https://github.com/aarushikaushikk/BorrowLoop/pull/59#issuecomment-7466701849) | Present |

The reviews were posted as PR comments by me, not as formal GitHub reviews, because our team rules don't let Claude write to GitHub.
