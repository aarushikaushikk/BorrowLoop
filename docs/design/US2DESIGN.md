# Manual listings with admin review (US-2 change): design

**Date:** 2026-12-06 · **Owner:** Aarushi (US-2, schema) · **Status:** draft for approval

## 1. Why

The team is removing the Claude API from the whole app because of API credits. US-2 currently asks Claude to suggest listing fields from the photo and to flag prohibited items. Without Claude, the lender types the fields by hand, and a community admin reviews **every** new listing before other members can see it.

## 2. Goals

- The lender uploads one photo, then types title, category, condition and description. No Claude call anywhere.
- Every newly saved listing is `PENDING_REVIEW` and hidden from other members until a community admin approves it.
- Admins have a review queue. The target is a decision within 24 hours, and the queue highlights anything waiting longer.
- Rejections carry a reason (and optional note) that the lender sees.
- Lenders can see their own listings and each one's review state.

## 3. Non-goals and anti-goals

- **No auto-publish.** Missing the 24h target never publishes anything; the listing just keeps waiting.
- **No notifications.** Lenders aren't notified of decisions in this change. Tracked as [#57](https://github.com/aarushikaushikk/BorrowLoop/issues/57) (Sprint 3).
- **No US-3 or US-5 code changes** (hard constraint, see §9). Viewing held listings on the item page and blocking dates on them is [#58](https://github.com/aarushikaushikk/BorrowLoop/issues/58) (Sprint 3).
- **No listing editing or resubmission.** An admin decision is final; a rejected lender creates a new listing.
- **No US-4 logic change.** US-4's Claude ranking is left for the team to revisit later; docs only get a flag.
- No re-review of listings already live.

## 4. Approaches considered

**Form shape (the main choice):**
- **A. Keep the two-step form (chosen).** Step 1 uploads and validates the photo and creates a `DRAFT`; step 2 is the details form, starting empty. Smallest change; most existing tests survive. Abandoned uploads leave a draft and a Cloudinary photo behind, as they already do today.
- **B. One combined form.** No leftover drafts, simpler end state, but rewrites the action, DAL, form and tests, and needs work to keep the chosen file when the server rejects a field. Rejected for scope: Sprint 2 ends 2026-12-07.

**Wait-time clock:** a new `submittedAt` column (chosen). `createdAt` is set at photo upload, not submission; `updatedAt` would silently restart on any future edit.

**Decision log:** columns on `Item` (chosen), because each listing is decided exactly once and decisions are final. A separate log table isn't needed.

## 5. Design

### 5.1 Creating a listing (remove Claude)

- `analyzePhotoAction` (in `src/app/(app)/c/[communityId]/items/new/actions.ts`): keep the guard, upload validation and Cloudinary upload; delete the `suggestListing` call and the parallel `Promise.all`. It creates the `DRAFT` with placeholder fields (empty title/description, `OTHER`, `GOOD`, as `MANUAL_ENTRY_FIELDS` does today) and `flagReason: null`. Its result no longer carries `suggestion` or `manualEntry`: `{ status: "ready"; draftId }`. Consider renaming it `uploadPhotoAction` (builder's call).
- `publishDraftListing` → **`submitDraftListing`** in `src/server/dal/listing-drafts.ts`: same scoping (owner, `DRAFT`, membership); always writes `status: PENDING_REVIEW` and `submittedAt: now`. No longer reads `flagReason`.
- `saveListingAction`: the success state is always `{ status: "saved" }` (pending review); drop the `"published"` outcome.
- `new-listing-form.tsx`:
  - Photo step button reads "Upload photo" / pending "Uploading…".
  - Details step starts empty, with the intro text "Add the details members will see." and no suggestion or manual-entry notices.
  - Saved notice: "Your listing is awaiting review. A community admin usually reviews new listings within 24 hours. Other members can't see it until it's approved." Links: "See my listings" and "Back to the community".
- **Delete:** `src/server/ai/` (all six files), `decideListingModeration`, `statusForFlagReason` and `src/server/domain/listing-moderation.ts` (with its test) if nothing else uses it, and `SAFETY_CHECK_FAILED` from `src/lib/items/prohibited.ts`.
- **Dependency:** uninstall `@anthropic-ai/sdk` (approved as part of this design). `.env.example`'s `ANTHROPIC_*` lines: Aarushi removes them, or explicitly authorizes Claude Code to.

### 5.2 Schema (one migration, explicit approval required before creating or running it)

Add to `Item`:

| Column | Type | Set when |
| --- | --- | --- |
| `submittedAt` | `DateTime?` | Lender saves the draft |
| `reviewedById` | `String?` → `User` (`onDelete: SetNull`) | Admin approves or rejects |
| `reviewedAt` | `DateTime?` | Admin approves or rejects |
| `reviewReason` | `String?` (rejection code, validated by Zod) | Rejection only |
| `reviewNote` | `String?` (≤ 500 chars) | Rejection, optional ("Other" requires it) |

Add an index supporting the queue: `@@index([communityId, status, submittedAt])` (replacing or alongside the existing `[communityId, status]`, builder's call).

Data step in the same migration: existing `PENDING_REVIEW` rows get `submittedAt = "updatedAt"`. Existing `PUBLISHED` rows are left as they are (they stay live). `flagReason` stays in the schema, unused by new code; existing values are kept.

### 5.3 Admin review queue

At `/c/[communityId]/admin`, replacing the placeholder in `community-admin-content.tsx`.

- **List:** `PENDING_REVIEW` items in that community, ordered by `submittedAt` ascending (oldest first). Each shows the cover photo, title, category, condition, description, lender's display name, and "waiting 26 hours". Items where `now − submittedAt > 24h` get a "Waiting over 24h" badge. Heading counts, e.g. "4 waiting · 1 over 24h". Empty state: "No listings are waiting for review."
- **Approve:** sets `PUBLISHED`, `reviewedById`, `reviewedAt`.
- **Reject:** the admin picks one reason and optionally adds a note; sets `ARCHIVED`, `reviewedById`, `reviewedAt`, `reviewReason`, `reviewNote`.
- **Rejection reasons** (fixed list, new client-safe module, e.g. `src/lib/items/review-reasons.ts`): the seven existing prohibited codes (`WEAPON`, `DRUGS`, `ALCOHOL_TOBACCO`, `PRESCRIPTION_MEDS`, `HAZARDOUS`, `ADULT`, `ID_DOCUMENTS`) plus `PHOTO_UNCLEAR`, `DETAILS_INCOMPLETE`, `OTHER`. Each has a lender-facing label. `OTHER` requires a note.
- **Own listings:** an admin **may** approve or reject a listing they own, for now. Every community has exactly one admin (joining creates a MEMBER and there's no promotion feature), so forbidding it would leave admins' listings stuck forever. The queue labels such items "Your listing". The log makes it visible because `reviewedById` equals `ownerId`. Revisit once admin promotion exists.
- **Showing the photo:** `next/image` with Cloudinary URLs (approved). `next.config.ts` gains `images.remotePatterns` allowing only `https://res.cloudinary.com/<CLOUDINARY_CLOUD_NAME>/image/upload/**`, with the cloud name read from the environment at build time. If the variable is missing, no remote pattern is added and the build doesn't break.
  - **Security note (for the PR):** Next's image optimizer will fetch only from our own Cloudinary account's upload path. URLs come from `ItemPhoto.url`, which is written by our upload code, never typed by users. So this doesn't open server-side fetching of arbitrary URLs (SSRF).
- **Link to the queue:** nothing links to `/c/[communityId]/admin` today. Add a "Review listings" link beside each community where the user's role is `ADMIN` on the communities list (`src/app/(app)/communities/communities-content.tsx`), which already loads the role. That's US-1 code, so US-3 and US-5 stay untouched.
- **"Over 24h"** is computed at request time from `submittedAt`. The page is already request-time (`connection()`), and nothing here is cached. No scheduled job exists or is added.

**Server rules for both actions (Server Actions, new file next to the admin page):**
- Session plus admin role for that community via `getCommunityAccess({ level: "admin" })`. Never trust a client-supplied role or community.
- Zod-validate `itemId`, decision, `reason` ∈ list, and `note` (trimmed, ≤ 500; required for `OTHER`). Only these fields are read.
- A conditional `updateMany` where `id`, `communityId`, `status: PENDING_REVIEW`, and the community has an `ADMIN` membership for `user.id`. A count of 0 means "not found or already decided", returned as one generic message. This makes double decisions and races safe, and keeps decisions final.
- `reviewedById` always comes from the session.

### 5.4 Lender's "My listings"

New page `/c/[communityId]/my-listings` (member level; the proxy already classifies non-admin `/c/` paths as member routes). Linked from the saved notice and from the community page (`src/app/(app)/c/[communityId]/page.tsx` nav, beside "← Your communities"). Not from `community-listings-content.tsx`, which US-3 also touched.

- Query scoped to `ownerId = session user`, that community, and the user's membership. It excludes `DRAFT`.
- **Awaiting review:** "Submitted 5 hours ago". No overdue warning to the lender.
- **Live:** links to the normal item page.
- **Not approved:** reason label and the admin's note (plain text).
- Held and rejected listings aren't linked to the item page (that's #58). *Update 2026-12-09: #58 links every listing on "My listings" to the item page, where the owner sees held listings with a banner and date controls, and rejected ones read-only.*
- Order: newest `submittedAt` first (builder may group by state).

### 5.5 Visibility (unchanged, confirmed)

`getCommunityWithListings` keeps showing only `PUBLISHED`. Item detail and availability (US-3) keep requiring `PUBLISHED`. So held and rejected listings stay invisible to other members, and to their owner outside "My listings".

## 6. Security

- Every new action and page authenticates on the server and scopes by membership/role **in the query**.
- Admin actions reject non-admins and admins of other communities. An admin reviewing their own listing is allowed and visible in the log (§5.3).
- `next.config.ts` change (`images.remotePatterns`), approved by Aarushi 2026-12-06, limited to our Cloudinary account (§5.3 security note).
- The rejection note is rendered as plain text and length-bounded. Lender-facing text never includes the admin's email.
- The lender's display name in the queue comes from `User.name`; no email.
- No secrets touched. Removing the Anthropic SDK shrinks the attack surface. `security.md` §10 is marked "not in use" rather than deleted.

## 7. Tests (Vitest; human runs the database suites per the existing workflow)

- **Domain/validation:** reason list and note rules (empty, 500, 501, `OTHER` without a note).
- **Submit:** saving sets `PENDING_REVIEW` + `submittedAt`. Another user's draft, a non-member, or an already-submitted draft gives not found. `status`/`flagReason` in form data are ignored.
- **Upload action:** asserts no AI module is imported or called (the module no longer exists); invalid uploads still never reach Cloudinary.
- **Queue DAL/actions (against Postgres):** non-admin and other-community admin denied; admin approving their own listing allowed and recorded with `reviewedById = ownerId`; approve → `PUBLISHED`; reject → `ARCHIVED` with reason/note; second decision fails; ordering oldest first; over-24h flag at 23h59m vs 24h01m with fake timers.
- **My listings:** only own, only this community, no drafts, rejection reason shown.
- **Regression:** `listings.test.ts` still shows only `PUBLISHED`.
- Update or delete existing tests that assert Claude behaviour (`analyze-action.test.ts`, `save-action.test.ts`, `listing-drafts` tests, `listing-moderation.test.ts`, `src/server/ai/*.test.ts`).

## 8. Docs

- **`docs/PRD.md`:**
  - US-2 is rewritten (manual entry, review of every listing, 24h target, no auto-publish, rejection reason visible, decisions final) and the open questions it settles are closed.
  - US-8 notes that the listing queue now exists.
  - US-4 and Borrow Match get "⚠ Needs team decision: Claude API removed".
- **`docs/architecture.md`:**
  - Remove §9.1; rewrite §9.3 (human review of every listing).
  - §2 drops the Anthropic SDK; §4 adds the new `Item` columns.
  - §12 records D6 (Cloudinary only) and D7 (hidden until review; no AI check) as decided, and flags US-4/§9.2/§9.4.
- **`docs/security.md`:** §10 marked not in use; review rules added (admin of that community only, self-review allowed for now and visible in the log, decisions final). The `next.config.ts` image change is noted under §13.
- **`docs/testing.md`:** drop AI-mock priorities; add queue tests.
- **`CLAUDE.md`:** AI features section and stack table say no runtime Claude calls.
- **Untouched:** `logs/**` (historical evidence).

## 9. Hard constraint: files that must not change

US-3 (merged) and US-5 (open draft PR #47) files must have **zero diff**. In particular:

- `src/server/dal/availability.ts` and its tests
- `src/app/(app)/c/[communityId]/items/[itemId]/**`
- `src/lib/validation/availability.ts`, `src/lib/dates/**`
- `src/app/(app)/c/[communityId]/community-listings-content.tsx`
- Anything in PR #47's file list (loan requests, booking, the notifier). None of it is on `main`.

Before reporting done, the builder runs `git diff --name-only main` and confirms none of these paths appear. PR #47 adds no schema changes, so the new migration doesn't conflict with it.

## 10. Left to the builder

- Exact file and function names beyond those named above; component split for the queue and My listings.
- Whether `listing-moderation.ts` is deleted or reduced.
- Index shape (§5.2).
- Copy tweaks within the meaning given.

## 11. Workflow and order of work

**Before starting:** merge `main` into `feature/Update-US2`, which picks up Pranav's read-only GitHub policy in `CLAUDE.md`. A trial merge on 2026-12-06 showed no conflicts; the branch's review-pr v2 work is untouched. Aarushi runs it (git mutations are human-only).

**Strict TDD under issue #7.** The whole change, including the queue, is tracked under US-2 (#7, labelled `tdd`). Tests are written from the rewritten acceptance criteria in Appendix A, which Aarushi pastes into #7 (Claude Code doesn't edit issues). Each cycle stops at red, green and refactor with the checkpoint report from `docs/testing.md` §6, and Aarushi commits. A note goes on US-8 (#21) that the listing queue now exists (Appendix B), posted by Aarushi.

Cycles, in order:
1. Remove Claude; saving sets `PENDING_REVIEW` (AC1–AC3). `submittedAt` lands with cycle 2.
2. Migration (explicit approval before creating or running it); `submittedAt` and review columns.
3. Admin queue: list, wait time, over-24h badge, approve, reject (AC4–AC8).
4. My listings (AC9).
5. Docs (§8).
6. Constraint check (§9), lint, `tsc`, build; database tests run by Aarushi.

## Appendix A: new body for issue #7 (Aarushi pastes)

```markdown
**Story:** As a lender, I want to upload a photo and fill in my listing details so that a community admin can approve it and members can borrow it.

**Change (2026-12-06):** The Claude API is removed from the app (API credits). Listings are filled in by hand and every new listing is reviewed by a community admin. Design: `docs/design/US2DESIGN.md`.

**Workflow:** strict TDD. Commit failing tests (`test: ... (red)`) before `feat: ... (green)` and `refactor: ...`.

## Acceptance criteria
- [ ] AC1: Given a JPEG or PNG under 5 MB, when uploaded, then it is stored in Cloudinary and the lender gets an empty details form (title, category, condition, description). No AI service is called.
- [ ] AC2: Given a file that isn't a JPEG or PNG, is empty or corrupt, or is 5 MB or larger, when uploaded, then it is rejected with a clear error and nothing is sent to Cloudinary.
- [ ] AC3: Given valid details, when the lender saves, then the listing is held for review (not visible to other members), its submission time is recorded, and the lender sees "awaiting review, usually within 24 hours". Status and owner are never taken from the form.
- [ ] AC4: Given a community admin, when they open the admin page, then they see that community's listings awaiting review, oldest first, with photo, details, lender name and time waiting. Listings from other communities never appear.
- [ ] AC5: Given a listing waiting more than 24 hours, when the admin views the queue, then it is marked "Waiting over 24h". Nothing is ever published automatically.
- [ ] AC6: Given a listing awaiting review, when an admin approves it, then it becomes visible to community members, and the admin and time are recorded.
- [ ] AC7: Given a listing awaiting review, when an admin rejects it, then they must pick a reason (and add a note for "Other", note ≤ 500 characters); the listing is archived and the admin, time, reason and note are recorded. The decision is final: the listing can't be edited or reviewed again.
- [ ] AC8: Given a user who isn't an admin of that community, when they open the queue or call approve/reject, then access is denied. Admins may review their own listings for now.
- [ ] AC9: Given a lender, when they open "My listings", then they see only their own listings in that community, labelled awaiting review (with submission time), live, or not approved (with the reason and note).

## Out of scope (tracked separately)
- Notifying lenders of decisions: #57
- Viewing and blocking dates on listings awaiting review: #58

## Definition of Done
- [ ] Every acceptance criterion is covered by a passing test
- [ ] Auth and role checks on every server action and route touched
- [ ] All input validated with Zod; no secrets in client code
- [ ] No US-3 or US-5 files changed
- [ ] CI green (lint, typecheck, tests)
- [ ] PR reviewed with C.L.E.A.R.; AI disclosure in the PR description
```

Also suggested: remove the `ai` label from #7.

## Appendix B: note for US-8 (#21) (Aarushi posts)

```markdown
Heads-up from US-2 (#7): the Claude API has been removed, so every new listing is now held for admin review. #7 adds a basic listing review queue on the community admin page: approve, reject with a reason and note, and a "Waiting over 24h" marker. US-8 can build on it for member reports, membership tools and lender notifications (#57).
```
