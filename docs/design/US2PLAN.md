# US-2 Manual Listings with Admin Review: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove the Claude API from listing creation, hold every new listing for admin review, and give admins a review queue and lenders a "My listings" page.

**Architecture:**
- **Upload step:** the existing two-step form stays. Step 1 validates the photo, uploads it to Cloudinary, and creates a `DRAFT`. Step 2 submits the details as `PENDING_REVIEW` with `submittedAt`.
- **Admin page:** a new review data layer (`listing-review.ts`) and one Server Action power the queue on the existing admin page. Approve sets `PUBLISHED`; reject sets `ARCHIVED` with a reason and note.
- **My listings:** a scoped data function plus a new page under `/c/[communityId]/my-listings`.

**Tech Stack:** Next.js 16.4 App Router (Server Actions, `cacheComponents`), React 19.3, Prisma 7 + PostgreSQL, Zod 4, Vitest 5, Tailwind v4, Cloudinary.

**Spec:** `docs/design/US2DESIGN.md` (read it alongside this plan).

## Global Constraints

- **TDD under issue #7.** Every task runs red → green → refactor. At **each** checkpoint, stop and report in the `docs/testing.md` §6 format (command, actual output, files changed, suggested commit message). **Aarushi makes every commit.** Claude Code runs no git mutations and no GitHub mutations.
- **No US-3 or US-5 file may change.** Forbidden paths:
  - `src/server/dal/availability.ts` (+ tests)
  - `src/app/(app)/c/[communityId]/items/[itemId]/**`
  - `src/lib/validation/availability.ts`
  - `src/lib/dates/**`
  - `src/app/(app)/c/[communityId]/community-listings-content.tsx`
  - every file in PR #47
- **Migrations:** get explicit approval before creating **and** before running any migration, including against the test database.
- **Never read or edit `.env*` files.** Removing the `ANTHROPIC_*` lines from `.env.example` is left to Aarushi.
- **Before using a Next API,** read the matching guide in `node_modules/next/dist/docs/`: mutations are in `01-app/01-getting-started/07-mutating-data.md`, `next/image` in the images guide.
- **Database integration suites** (`prisma/*.test.ts`) are run by Aarushi against the test database. Claude runs unit suites with `npm test -- <path>`.
- **Review target:** 24 hours, where over 24h means `now − submittedAt > 24h` (exactly 24h00m is not over).
- **Rejection note:** ≤ 500 characters after trimming. Required when the reason is `OTHER`.
- **Rejection reasons:** `WEAPON`, `DRUGS`, `ALCOHOL_TOBACCO`, `PRESCRIPTION_MEDS`, `HAZARDOUS`, `ADULT`, `ID_DOCUMENTS`, `PHOTO_UNCLEAR`, `DETAILS_INCOMPLETE`, `OTHER`.
- **User-facing errors** are generic and fixed. Never show Zod, Prisma or internal text. All user text renders as plain text.
- **Admins may review their own listings.**

## Review Focus

1. **A whitespace-only note with reason `OTHER`** must be rejected as "note required", not saved as empty. Covered in Task 3.
2. **An admin whose role was removed after the queue loaded** must get the generic error, and the listing must stay unchanged. Covered in Task 4 (database test).
3. **A pending listing with no photo** (older data) must render in the queue with a "No photo" placeholder, not crash. Covered in Task 6.
4. **A pending listing whose owner has no name** must show "A member", never an email. Covered in Task 6.
5. **Listings held before this change** (`flagReason = "SAFETY_CHECK_FAILED"`, `submittedAt` backfilled) must appear in the queue and be decidable like any other. Covered in Task 4 (database test).

---

### Task 0: Prerequisites (Aarushi, no code)

- [ ] Run `git merge main` on `feature/Update-US2`. The trial merge showed no conflicts.
- [ ] Paste the design's Appendix A over issue #7's body, and post Appendix B on #21.
- [ ] Optionally remove the `ai` label from #7, and the `ANTHROPIC_*` lines from `.env.example`.

---

### Task 1: Remove Claude; saving holds the listing for review (AC1–AC3, no schema change)

**Files:**
- Modify: `src/app/(app)/c/[communityId]/items/new/actions.ts`
- Modify: `src/app/(app)/c/[communityId]/items/new/new-listing-form.tsx`
- Modify: `src/server/dal/listing-drafts.ts`
- Modify: `src/lib/items/prohibited.ts` (delete `SAFETY_CHECK_FAILED`)
- Delete: `src/server/ai/` (all six files), `src/server/domain/listing-moderation.ts` and `listing-moderation.test.ts`
- Rename and modify tests: `items/new/analyze-action.test.ts` → `items/new/upload-action.test.ts`; also modify `items/new/save-action.test.ts`, `src/server/dal/listing-drafts.test.ts` and `prisma/listing-drafts.test.ts`
- Modify: `package.json` and `package-lock.json` via `npm uninstall @anthropic-ai/sdk`

**Interfaces:**
- Produces:
  - `uploadPhotoAction(prev: UploadPhotoState, formData: FormData): Promise<UploadPhotoState>`, where `UploadPhotoState = { status: "idle" } | { status: "error"; message: string } | { status: "ready"; draftId: string }`. This replaces `analyzePhotoAction` and `AnalyzePhotoState`.
  - `saveListingAction(prev: SaveListingState, formData: FormData): Promise<SaveListingState>`, where `SaveListingState = { status: "idle" } | { status: "error"; message: string; fieldErrors?: Partial<Record<SaveListingField, string>> } | { status: "saved" }`.
  - `createDraftListing(user, input: DraftListingInput, getClient?)`. `DraftListingInput` loses `flagReason`, and `flagReason` is no longer written.
  - `submitDraftListing(user: AuthenticatedUser, input: SubmitDraftInput, getClient?: () => DraftDb): Promise<"submitted" | "not_found">`. This replaces `publishDraftListing`. `SubmitDraftInput` has the same shape as today's `PublishDraftInput`.

- [ ] **Step 1: Write the failing tests**
  - `upload-action.test.ts` (rewrite of the analyze tests; keep the access, file-validation and error cases as they are):
    - `"uploads the photo, creates the draft with placeholder fields, and returns only the draft id"`: asserts `createDraftListing` was called with `{ communityId, title: "", description: "", category: "OTHER", condition: "GOOD", photo }` and **no** `flagReason` key, and that the result `toEqual({ status: "ready", draftId })`.
    - `"never imports an AI module"`: `await expect(import("@/server/ai/listing-suggestion")).rejects.toThrow()`.
    - Remove every `vi.mock("@/server/ai/...")`.
  - `save-action.test.ts`:
    - Mock `submitDraftListing` in place of `publishDraftListing`.
    - `"returns saved (awaiting review) when the draft is submitted"`: the mock resolves `"submitted"` and the result `toEqual({ status: "saved" })`.
    - Remove the `published` and `pending_review` outcome cases. Keep the access, validation, ignored-fields and not-found cases.
  - `src/server/dal/listing-drafts.test.ts` (`describe("submitDraftListing")`):
    - `"always writes PENDING_REVIEW, whatever flagReason is stored"`: `updateMany` data has `status: "PENDING_REVIEW"`, and the draft's `flagReason` is not read.
    - Same scoping test as today (id, owner, `DRAFT`, membership).
    - `"returns 'not_found' when updateMany matches nothing"`.
  - `prisma/listing-drafts.test.ts`:
    - `aliceDraft()` loses its `flagReason` parameter.
    - `"submits the owner's draft as PENDING_REVIEW with the edited fields"` replaces the publish test. Keep the other-member, already-submitted and removed-member cases, now on `submitDraftListing`.

- [ ] **Step 2: Run the unit tests and confirm they fail for the right reason**

  Run: `npm test -- "src/app/(app)/c/[communityId]/items/new" src/server/dal/listing-drafts.test.ts`

  Expected: FAIL. `uploadPhotoAction` and `submitDraftListing` aren't exported, and the AI import still resolves. Not syntax or config errors.

- [ ] **Step 3: STOP. RED checkpoint report. Aarushi commits** (`test(us2): manual entry and review hold, no Claude (red) (#7)`) and runs `npx vitest run prisma/listing-drafts.test.ts`. Expected: FAIL.

- [ ] **Step 4: Implement**
  - Delete `src/server/ai/` and `listing-moderation.ts` (with its test). Remove `SAFETY_CHECK_FAILED`.
  - Run `npm uninstall @anthropic-ai/sdk`. This was approved in the design.
  - Write `submitDraftListing` as a single conditional `updateMany` (no prior read), setting the four fields plus `status: ItemStatus.PENDING_REVIEW`.
  - Rename `analyzePhotoAction` to `uploadPhotoAction`. Drop the `Promise.all`, keep the upload, and pass `MANUAL_ENTRY_FIELDS` (renamed `PLACEHOLDER_FIELDS`).
  - Update the form, using this exact copy:
    - Photo button: `"Upload photo"`, and `"Uploading…"` while pending.
    - Details intro: `"Add the details members will see."`
    - Details fields start empty. Remove the suggestion and manual-entry branches.
    - Saved notice heading: `"Your listing is awaiting review"`.
    - Saved notice body: `"A community admin usually reviews new listings within 24 hours. Other members can't see it until it's approved."`
    - Saved notice link: `"Back to the community"`. The "See my listings" link is added in Task 7.

- [ ] **Step 5: Run the tests and confirm they pass**

  Run: `npm test -- "src/app/(app)/c/[communityId]/items/new" src/server/dal/listing-drafts.test.ts && npx tsc --noEmit && npm run lint`

  Expected: all PASS, with no type or lint errors.

- [ ] **Step 6: STOP. GREEN checkpoint report. Aarushi commits** (`feat(us2): remove Claude and hold every new listing for review (green) (#7)`) and runs the `prisma/listing-drafts.test.ts` suite. Expected: PASS.

- [ ] **Step 7: Refactor** (for example, remove now-unused imports and types such as `ListingFlagReason`). Re-run Step 5, then **STOP. REFACTOR checkpoint report.**

---

### Task 2: Schema migration and `submittedAt` (AC3)

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/<timestamp>_listing_review/migration.sql`
- Modify: `src/server/dal/listing-drafts.ts` and both `listing-drafts` test files

**Interfaces:**
- Produces new `Item` fields: `submittedAt DateTime?`, `reviewedById String?`, `reviewedAt DateTime?`, `reviewReason String?`, `reviewNote String?`, with the relation `reviewedBy User? @relation("ItemReviewer", fields: [reviewedById], references: [id], onDelete: SetNull)`.
- `User` gains `itemsReviewed Item[] @relation("ItemReviewer")`.
- Because `Item` now has two relations to `User`, name the existing ones: `owner ... @relation("ItemOwner", ...)` and `User.items Item[] @relation("ItemOwner")`. Renaming relations changes no columns.
- Index: `@@index([communityId, status, submittedAt])`, replacing `@@index([communityId, status])`.

- [ ] **Step 1: Write the failing tests**
  - Unit: `"stamps submittedAt with the current time"`. Use fake timers set to `2026-12-06T10:00:00Z` and assert that `updateMany` data has `submittedAt: new Date("2026-12-06T10:00:00Z")`.
  - Database: the submit test also asserts `submittedAt` is not null.
- [ ] **Step 2: Run the tests.** Run: `npm test -- src/server/dal/listing-drafts.test.ts`. Expected: FAIL, because `submittedAt` isn't in the data.
- [ ] **Step 3: STOP. RED checkpoint.** Aarushi commits.
- [ ] **Step 4: STOP for migration approval.** Show the schema diff, then:
  - After approval, run `npx prisma migrate dev --create-only --name listing_review` against the database Aarushi names.
  - Append the backfill SQL below to the generated file, and show the full SQL.
  - Get approval again before applying it.

  ```sql
  UPDATE "Item" SET "submittedAt" = "updatedAt" WHERE "status" = 'PENDING_REVIEW' AND "submittedAt" IS NULL;
  ```
- [ ] **Step 5: Apply the migration once approved.** Run `npx prisma generate`. In `submitDraftListing`, add `submittedAt: new Date()`.
- [ ] **Step 6: Verify.** Run: `npm test -- src/server/dal/listing-drafts.test.ts && npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 7: STOP. GREEN checkpoint.** Aarushi commits (`feat(us2): add review columns and stamp submittedAt (green) (#7)`) and runs the database suite. Then do the refactor checkpoint if anything needs cleaning up.

---

### Task 3: Review rules: reasons, note validation, wait time (AC5, AC7)

**Files:**
- Create: `src/lib/items/review-reasons.ts` and `src/lib/items/review-reasons.test.ts`
- Create: `src/lib/items/review-wait.ts` and `src/lib/items/review-wait.test.ts`

Both modules are client-safe, with no `server-only` import.

**Interfaces:**
- Produces from `review-reasons.ts`:
  - `REVIEW_REASON_CODES` (a readonly tuple of the 10 codes above) and the type `ReviewReasonCode`.
  - `REVIEW_REASON_LABELS: Record<ReviewReasonCode, string>`, checked with `satisfies`. The labels: "Weapon", "Drugs", "Alcohol or tobacco", "Prescription medication", "Hazardous item", "Adult content", "ID or personal documents", "Photo unclear", "Details incomplete or inaccurate", "Other".
  - `REVIEW_NOTE_MAX = 500`.
  - `reviewDecisionSchema`: a Zod discriminated union on `decision`: `{ decision: "approve" } | { decision: "reject"; reason: ReviewReasonCode; note: string | null }`. The note is trimmed, with empty → `null`, max 500, and required (non-null) when the reason is `OTHER`. Type `ReviewDecision`.
- Produces from `review-wait.ts`:
  - `REVIEW_TARGET_MS = 24 * 60 * 60 * 1000`
  - `isOverReviewTarget(submittedAt: Date, now: Date): boolean`, true only when `now − submittedAt > REVIEW_TARGET_MS`.
  - `hoursWaiting(submittedAt: Date, now: Date): number`, as whole hours, floored, never negative.

- [ ] **Step 1: Write the failing tests**
  - Reasons:
    - Accepts approve.
    - Accepts reject with `PHOTO_UNCLEAR` and no note (`note: null`).
    - Rejects an unknown reason.
    - Rejects `OTHER` with a missing note, and with `"   "`.
    - Accepts a 500-character note and rejects a 501-character one (both after trimming).
    - Accepts a note with surrounding spaces and stores it trimmed.
    - Every code has a label.
  - Wait:
    - Exactly 24h00m00s is `false`; 24h00m01s is `true`; 23h59m is `false`.
    - `hoursWaiting` at 26h30m is `26`.
    - A future `submittedAt` gives `0`.
- [ ] **Step 2: Run the tests.** Run: `npm test -- src/lib/items/review-reasons.test.ts src/lib/items/review-wait.test.ts`. Expected: FAIL, because the modules don't exist.
- [ ] **Step 3: STOP. RED checkpoint.**
- [ ] **Step 4: Implement both modules** to the interfaces above.
- [ ] **Step 5: Re-run the tests.** Expected: PASS.
- [ ] **Step 6: STOP. GREEN checkpoint.** Then refactor and **STOP. REFACTOR checkpoint.**

---

### Task 4: Review data layer (AC4, AC6–AC8)

**Files:**
- Create: `src/server/dal/listing-review.ts` and `src/server/dal/listing-review.test.ts` (unit, with a mocked client)
- Create: `prisma/listing-review.test.ts` (database)

**Interfaces:**
- Consumes `ReviewDecision` from Task 3.
- Produces:
  - `PendingListing = { id: string; title: string; description: string; category: ItemCategory; condition: ItemCondition; submittedAt: Date; ownerName: string | null; isOwn: boolean; photo: { url: string; width: number | null; height: number | null } | null }`
  - `listPendingListings(user: AuthenticatedUser, communityId: string, getClient?): Promise<PendingListing[]>`
    - Scope: the community has an `ADMIN` membership for `user.id`, `status: PENDING_REVIEW`.
    - Order: `submittedAt` ascending, then `id` ascending.
    - Photo: the one at position 0.
    - Selects `owner.name` only, never the email.
    - Returns `[]` when the user isn't an admin.
  - `reviewListing(user: AuthenticatedUser, input: { communityId: string; itemId: string; decision: ReviewDecision }, getClient?): Promise<"reviewed" | "not_found">`
    - A single conditional `updateMany` where `{ id, communityId, status: PENDING_REVIEW, community: { memberships: { some: { userId: user.id, role: "ADMIN" } } } }`.
    - Approve writes `status: PUBLISHED, reviewedById: user.id, reviewedAt: now`.
    - Reject writes `status: ARCHIVED`, the same two fields, plus `reviewReason` and `reviewNote`.
    - A count of 0 returns `"not_found"`.

- [ ] **Step 1: Write the failing tests**
  - Unit:
    - The where clause includes the admin-membership filter and `PENDING_REVIEW`.
    - `reviewedById` comes from `user.id` even when the input carries other ids.
    - Approve data has no `reviewReason`.
    - Reject data has both the reason and the note.
    - A count of 0 gives `"not_found"`.
    - `isOwn` is true when the owner is the session user.
  - Database fixtures: Alpha with admin Ann, members Mo and Lee; Beta with admin Bea.
    - Bea can't list or review Alpha items: `[]`, then `"not_found"`, and the item is unchanged.
    - Mo, who isn't an admin, gets `"not_found"`.
    - Ann approves → `PUBLISHED`, with `reviewedById = Ann` and `reviewedAt` set.
    - Ann rejects with `OTHER` and a note → `ARCHIVED`, with the reason and note stored.
    - A second decision on the same item gives `"not_found"` and the first decision stays.
    - Ann approves her own listing → `"reviewed"`, with `reviewedById = ownerId`.
    - Ann is demoted to `MEMBER` and then reviews → `"not_found"`, unchanged (Review Focus 2).
    - A legacy item with `flagReason: "SAFETY_CHECK_FAILED"` and `submittedAt` set is listed and can be approved (Review Focus 5).
    - Ordering is oldest `submittedAt` first.
    - `DRAFT` and `PUBLISHED` items are never listed.
- [ ] **Step 2: Run the tests.** Run: `npm test -- src/server/dal/listing-review.test.ts`. Expected: FAIL, because the module is missing.
- [ ] **Step 3: STOP. RED checkpoint.** Aarushi commits and runs `npx vitest run prisma/listing-review.test.ts`. Expected: FAIL.
- [ ] **Step 4: Implement `listing-review.ts`** (with `import "server-only"`).
- [ ] **Step 5: Re-run the unit tests.** Expected: PASS.
- [ ] **Step 6: STOP. GREEN checkpoint.** Aarushi runs the database suite (expected PASS) and commits. Then refactor and the refactor checkpoint.

---

### Task 5: Review Server Action (AC6–AC8)

**Files:**
- Create: `src/app/(app)/c/[communityId]/admin/actions.ts` and `src/app/(app)/c/[communityId]/admin/review-action.test.ts`

**Interfaces:**
- Consumes `reviewDecisionSchema` (Task 3) and `reviewListing` (Task 4).
- Produces:
  - `ReviewListingState = { status: "idle" } | { status: "error"; message: string } | { status: "done"; decision: "approve" | "reject" }`
  - `reviewListingAction(prev: ReviewListingState, formData: FormData): Promise<ReviewListingState>`
- Form fields read: `communityId`, `itemId` (validated with the same id regex as `draftId`), `decision`, `reason`, `note`. Nothing else is read.
- Access: `getCommunityAccess({ params: { communityId }, level: "admin", callbackPath: COMMUNITIES_PATH })`. Any decision other than allow returns the generic error.
- Error copy:
  - `"We couldn't save that decision. Refresh the page and try again."` for access problems, not-found, and thrown errors.
  - `"Choose a reason, and add a note of up to 500 characters (required for Other)."` for validation failures.
- After a successful decision, refresh the admin page's data using the mutation guide (`07-mutating-data.md`).

- [ ] **Step 1: Write the failing tests** (mock `getCommunityAccess` and `reviewListing`, as `save-action.test.ts` does):
  - A signed-out redirect propagates.
  - Non-admin and other-community callers get the generic error and `reviewListing` isn't called.
  - Approve passes `{ id: session }` and `{ communityId, itemId, decision: { decision: "approve" } }`.
  - Reject with `PHOTO_UNCLEAR` passes `note: null`.
  - `OTHER` without a note gives the validation message and no call.
  - Extra fields `reviewedById`, `status` and `ownerId` are ignored.
  - `"not_found"` and thrown errors give the generic message.
  - Success returns `{ status: "done", decision }`.
- [ ] **Step 2: Run the tests.** Run: `npm test -- "src/app/(app)/c/[communityId]/admin/review-action.test.ts"`. Expected: FAIL.
- [ ] **Step 3: STOP. RED checkpoint.**
- [ ] **Step 4: Implement the action.**
- [ ] **Step 5: Re-run the tests.** Expected: PASS.
- [ ] **Step 6: STOP. GREEN checkpoint.** Then refactor and the refactor checkpoint.

---

### Task 6: Admin queue UI, image config, and admin link (AC4, AC5)

**Files:**
- Modify: `src/app/(app)/c/[communityId]/admin/community-admin-content.tsx` and `community-admin.test.ts`
- Create: `src/app/(app)/c/[communityId]/admin/review-listing-form.tsx` (Client Component: reason select, note textarea, Approve and Reject buttons, using `useActionState(reviewListingAction)`)
- Modify: `next.config.ts`, adding `images.remotePatterns`
- Modify: `src/app/(app)/communities/communities-content.tsx` and `communities.test.ts`

**Interfaces:**
- Consumes `listPendingListings`, `isOverReviewTarget`, `hoursWaiting`, `REVIEW_REASON_LABELS` and `reviewListingAction`.
- `remotePatterns`: when `process.env.CLOUDINARY_CLOUD_NAME` is set, add `{ protocol: "https", hostname: "res.cloudinary.com", pathname: \`/${cloudName}/image/upload/**\` }`; otherwise use `[]`. Add a comment holding the security note from design §5.3. This change was approved on 2026-12-06.
- Queue copy:
  - Heading: `"Listings awaiting review"`, with the count line `"{n} waiting · {m} over 24h"`.
  - Badge: `"Waiting over 24h"`.
  - Wait line: `"Waiting {h} hours"` (`"Waiting less than an hour"` when 0).
  - Lender line: `"Listed by {ownerName ?? "A member"}"`.
  - Own listing label: `"Your listing"`.
  - Empty state: `"No listings are waiting for review."`
  - No-photo placeholder: `"No photo"`.
- Communities list: for `role === "ADMIN"`, add a link `"Review listings"` to `/c/{id}/admin`.

- [ ] **Step 1: Write the failing tests** (`renderToStaticMarkup`; mock `@/server/dal/listing-review`; mock `next/image` to render a plain `img`; fake timers at a fixed now):
  - The empty state renders.
  - Two items render oldest first, with "Waiting 26 hours" and the badge on the 26h item only. The count line reads "2 waiting · 1 over 24h".
  - A null `ownerName` shows "A member" (Review Focus 4).
  - A null photo shows "No photo" (Review Focus 3).
  - `isOwn` shows "Your listing" and the buttons are still present.
  - A title like `<script>` is escaped.
  - `listPendingListings` is called with the session user and the validated community id.
  - The existing access tests stay green.
  - `communities.test.ts`: the admin card has the "Review listings" link to `/c/{id}/admin`; the member card doesn't.
- [ ] **Step 2: Run the tests.** Run: `npm test -- "src/app/(app)/c/[communityId]/admin" "src/app/(app)/communities"`. Expected: FAIL.
- [ ] **Step 3: STOP. RED checkpoint.**
- [ ] **Step 4: Implement** the queue, the form, the config and the link.
- [ ] **Step 5: Re-run the tests,** then `npx tsc --noEmit && npm run lint && npm run build`. Expected: PASS, and the build succeeds.
- [ ] **Step 6: STOP. GREEN checkpoint.** Then refactor and the refactor checkpoint.

---

### Task 7: My listings (AC9)

**Files:**
- Create: `src/server/dal/my-listings.ts` and `src/server/dal/my-listings.test.ts`
- Create: `prisma/my-listings.test.ts`
- Create: `src/app/(app)/c/[communityId]/my-listings/page.tsx`, `my-listings-content.tsx` and `my-listings.test.ts`
- Modify: `src/lib/auth/routes.ts`, adding `"/my-listings"` to `communityPathFor`'s subpath union
- Modify: `src/app/(app)/c/[communityId]/page.tsx`, adding a "My listings" link in the nav
- Modify: `new-listing-form.tsx`, adding a "See my listings" link on the saved notice

**Interfaces:**
- Consumes `REVIEW_REASON_LABELS` and `hoursWaiting`.
- Produces:
  - `MyListing = { id: string; title: string; state: "awaiting_review" | "live" | "not_approved"; submittedAt: Date | null; reviewReason: ReviewReasonCode | null; reviewNote: string | null }`
  - `listMyListings(user: AuthenticatedUser, communityId: string, getClient?): Promise<MyListing[]>`
    - Scope: `ownerId = user.id`, `communityId`, a membership for `user.id`, and `status` in `PENDING_REVIEW | PUBLISHED | ARCHIVED`.
    - Order: `submittedAt` descending (nulls last), then `createdAt` descending.
    - An unrecognised stored reason maps to `null`.
- Page: member-level `getCommunityAccess`, with `notFound()` for non-members, following `community-listings-content.tsx`'s pattern (`connection()` then `Suspense`).
- Copy:
  - Heading: `"My listings"`.
  - State labels: `"Awaiting review"` (with `"Submitted {h} hours ago"`, or `"Submitted less than an hour ago"`), `"Live"` (the title links to the item page), `"Not approved"` (with `"Reason: {label}"` and the note, if any).
  - Empty state: `"You haven't listed anything in this community yet."`

- [ ] **Step 1: Write the failing tests**
  - Unit DAL: scoping (owner from the session, membership, statuses exclude `DRAFT`) and the state mapping.
  - Database:
    - Only own listings in this community. Another member's listings and the user's own listings in another community are absent.
    - Drafts are absent.
    - A rejected listing returns its reason and note.
    - A non-member gets `[]`.
  - Content:
    - The three states render with their copy, and the note is escaped.
    - Only live listings link to the item page.
    - A non-member gets not-found.
    - The empty state renders.
- [ ] **Step 2: Run the tests.** Run: `npm test -- src/server/dal/my-listings.test.ts "src/app/(app)/c/[communityId]/my-listings"`. Expected: FAIL.
- [ ] **Step 3: STOP. RED checkpoint.** Aarushi runs `prisma/my-listings.test.ts` (expected FAIL).
- [ ] **Step 4: Implement** the data function, the page and the links.
- [ ] **Step 5: Re-run the tests,** then `npx tsc --noEmit && npm run lint`. Expected: PASS.
- [ ] **Step 6: STOP. GREEN checkpoint.** Aarushi runs the database suite and commits. Then refactor and the refactor checkpoint.

---

### Task 8: Docs (design §8)

**Files:** `docs/PRD.md`, `docs/architecture.md`, `docs/security.md`, `docs/testing.md`, `CLAUDE.md`. `logs/**` must not change.

- [ ] Apply exactly the edits listed in design §8. US-4 and Borrow Match get only a "⚠ Needs team decision: Claude API removed" note.
- [ ] Verify: `grep -rn "Anthropic\|ANTHROPIC" docs CLAUDE.md src` shows only historical or "not in use" mentions.
- [ ] **STOP.** Report the edits; Aarushi commits (`docs(us2): record manual listings and admin review (#7)`).

---

### Task 9: Final verification

- [ ] **Constraint check.** Run: `git diff --name-only main...HEAD`. Expected: no forbidden path from Global Constraints appears.
- [ ] **No Claude left in the app.** Run: `grep -rn "@anthropic-ai\|server/ai" src package.json`. Expected: no output.
- [ ] **Unit tests, lint, types and build.** Run: `npm test && npm run lint && npx tsc --noEmit && npm run build`. Expected: all PASS (database suites skip without `TEST_DATABASE_URL`).
- [ ] **Database suites and coverage (Aarushi).** Aarushi runs the full suite with the test database, plus `npm run test:coverage`. Expected: PASS, coverage ≥ 70%.
- [ ] **Final report.** Give actual outputs, every file changed, the AC1–AC9 → test mapping, and the PR security checklist (`docs/security.md` §14). Note that manual browser verification is pending unless it was done.
