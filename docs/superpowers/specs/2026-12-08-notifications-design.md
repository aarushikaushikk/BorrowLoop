# #57 Notification system: listing review outcomes first

> **Status (2026-12-08): implemented** (steps 1–6). Built as designed, plus one addition made during step 3: notifications are read only for communities the user still belongs to, so leaving or being removed hides that community's notifications. Architecture summary: `docs/architecture.md` §11a.

## Context
Admins now approve or reject every new listing (US-2, #7), but lenders only find out by opening "My listings". #57 adds notifications: the lender hears about each decision, and a rejection notice includes its reason and note. The same mechanism should later carry US-4 open-request alerts, US-6 reminders and US-8 moderation outcomes.

**Decided with Aarushi (2026-12-08):**
- D16: **in-app only**. No email provider, no new dependency.
- Notifications go **both ways**:
  1. When a lender submits a listing, the community's admins are notified that a new listing is waiting.
  2. When an admin decides, the lender is notified of the outcome.
- Each event and its notification are written **in the same transaction**.
- A `/notifications` page covers all of the user's communities and shows an unread count link.
- Step 1 goes beyond #57's written criteria. Add it to the issue's acceptance criteria (you edit the issue).

## Design

### Data: new `Notification` model (schema change, needs migration approval)
```prisma
enum NotificationType { LISTING_SUBMITTED  LISTING_APPROVED  LISTING_REJECTED }

model Notification {
  id          String           @id @default(cuid())
  userId      String           // recipient, always from the DB
  communityId String
  type        NotificationType
  itemId      String?          // US-4/6/8 add their own nullable FK later
  createdAt   DateTime         @default(now())
  readAt      DateTime?
  user      User      @relation(fields: [userId], references: [id], onDelete: Cascade)
  community Community @relation(fields: [communityId], references: [id], onDelete: Cascade)
  item      Item?     @relation(fields: [itemId], references: [id], onDelete: Cascade)
  @@index([userId, readAt, createdAt])
}
```
- My call: the notice **points at the item** instead of copying title/reason/note. Reason and note are final (a decision can't be redone), so joining at read time always gives the same content and nothing gets duplicated. No JSON payload; each future story adds an enum value plus a typed nullable FK.
- Stores no email, location or chat. Nothing that holds those can be joined in for display.

### Notifier: `src/server/notifications/notifier.ts` (`server-only`)
- `type NotificationTx = Pick<Prisma.TransactionClient, "notification">`
- `interface Notifier { notify(tx, input: NotificationInput): Promise<void> }`
- `NotificationInput` is a discriminated union on `type` (`LISTING_APPROVED | LISTING_REJECTED` with `userId, communityId, itemId`), so later stories extend the union.
- `prismaNotifier` is the default. It runs `tx.notification.create`.

- `notifyMany(tx, inputs[])` (`createMany`) handles several recipients at once, for admins now and community lenders in US-4 later.

### Step 1, writing it: `src/server/dal/listing-drafts.ts` → `submitDraftListing`
Change `submitDraftListing(user, input, getClient, notifier = prismaNotifier)` so it runs inside `getClient().$transaction` (`DraftDb` already includes `$transaction`):
1. The same conditional `tx.item.updateMany` as today. `count === 0` → `"not_found"`, and nothing is written.
2. Read the item's `communityId` from the row, then the recipients: `tx.membership.findMany({ where: { communityId, role: ADMIN, userId: { not: user.id } }, select: { userId } })`. Recipients come only from the DB, and a lender who is the admin isn't told about their own listing.
3. `notifier.notifyMany(tx, admins.map(a => ({ type: LISTING_SUBMITTED, userId: a.userId, communityId, itemId })))`. If there are no admins, nothing is written.

`items/new/actions.ts` stays unchanged.

### Step 2, writing it: `src/server/dal/listing-review.ts` → `reviewListing`
Change `reviewListing(user, input, getClient, notifier = prismaNotifier)` so it runs inside `getClient().$transaction(async (tx) => …)`:
1. The same conditional `tx.item.updateMany` with `adminScope` as today. `count === 0` → `"not_found"`, and nothing is written.
2. `tx.item.findUniqueOrThrow({ where: { id }, select: { ownerId: true } })` reads the recipient from the row, never from input.
3. `notifier.notify(tx, { type: approve ? LISTING_APPROVED : LISTING_REJECTED, userId: ownerId, communityId, itemId })`.

Any throw rolls the decision back, and the action already turns that into the generic "couldn't save" error. `ReviewDb` widens to include `$transaction`. Self-review still notifies (the owner is the admin), and that's harmless.
`admin/actions.ts` stays unchanged.

### Reading it: `src/server/dal/notifications.ts`
- `listNotifications(user, limit = 50)`: `where: { userId: user.id }`, newest first. Selects type, createdAt, readAt, `community { id, name }`, `item { id, title, reviewReason, reviewNote }`. Maps to a view type and uses `toReviewReason` (move it from `my-listings.ts` to `src/lib/items/review-reasons.ts` so both share it).
- `countUnread(user)`: `count({ where: { userId, readAt: null } })`.
- `markRead(user, upTo: Date)`: `updateMany({ where: { userId, readAt: null, createdAt: { lte: upTo } }, data: { readAt: now } })`, so a notice that arrives while the page is open stays unread.

### UI
- `src/app/(app)/notifications/page.tsx` + `notifications-content.tsx` (inside `<Suspense>`, `requireUser`, no `"use cache"`). Newest first, unread in bold.
  - Approved: "Your listing *Drill* in *Dorm A* was approved and is now live."
  - Rejected: "…was not approved: *Photo unclear*." Plus the note as plain text.
  - Admin (new listing): "*Sam* submitted *Drill* for review in *Dorm A*." Links to `/c/<communityId>/admin`. Shows the lender's name only, never their email.
    - My call: once the listing is no longer `PENDING_REVIEW` (checked by joining `item.status`), the notice also shows "Already reviewed". Nothing is deleted.
    - The admin link is a link only. The admin page still runs its own admin check, so a demoted admin gets 403 there.
  - Lender notices link to `/c/<communityId>/my-listings`. Empty state: "No notifications yet."
- Marking read: a small client component calls `markNotificationsReadAction(upTo)` **on mount**, with no write during render (with `partialPrefetching`, a render can happen on prefetch). The action runs `requireUser`, Zod-validates `upTo` as an ISO datetime, and calls `markRead`.
- `NotificationsLink`: a server component showing "Notifications (n)", added to the nav on `/communities` and `/c/[communityId]`, wrapped in `<Suspense fallback={null}>`.
- Add `/notifications` to the protected routes in `src/lib/auth/routes.ts` / `proxy-rules.ts` if they list routes explicitly (check during implementation).

### Docs
- `docs/architecture.md`: D16 is decided (in-app, `Notification` entity), and §4 gains a Notification row.
- `docs/PRD.md`: US-2 out-of-scope note: #57 done.
- Design doc: `docs/superpowers/specs/2026-12-08-notifications-design.md`, written once this plan is approved.

## Reused
- `adminScope`, `reviewListing` (`src/server/dal/listing-review.ts`)
- `getCommunityAccess` / `requireUser` (`src/server/auth/`)
- `REVIEW_REASON_CODES`, reason labels (`src/lib/items/review-reasons.ts`, `src/lib/items/labels.ts`)
- `CommunitySubpageLink`, page layout and Suspense patterns from `my-listings/page.tsx`
- Fake-client unit test pattern (`src/server/dal/listing-review.test.ts`) and the real-DB fixture pattern (`prisma/listing-review.test.ts`, `RUN` prefix cleanup)

## Order (TDD, stopping at each RED / GREEN / REFACTOR for you to commit)
1. Schema + migration. **Stop for your explicit approval** before `prisma migrate dev --create-only --name notifications`. You review and run it.
2a. Notifier + `submitDraftListing` transaction. Unit tests with a mock notifier:
   - Every admin of the item's community is notified, and nobody else.
   - A lender who is an admin isn't notified.
   - A community with no admins gets no call.
   - `not_found` gets no call.
   - A notifier throw propagates.
2b. `reviewListing` transaction. Unit tests with a fake `$transaction` and a mock notifier: approve/reject both notify the owner from the DB row with the right type; `not_found` doesn't notify; a notifier throw propagates (rollback); input never supplies the recipient.
3. Notifications DAL: unit tests for the scoping where-clauses, the `upTo` boundary, and plain mapping.
4. Page, mark-read action, nav link: tests for rendering, unauthenticated redirect, and Zod rejection of a bad `upTo`.
5. DB suite `prisma/notifications.test.ts` (you run `npm run test:db`):
   - The decision and the notice commit together.
   - Notifier failure rolls back the decision.
   - A second decision creates no second notice.
   - User B never sees or marks user A's notices.
   - A cross-community admin creates nothing.
   - Submit notifies only that community's admins. The Beta admin and Alpha members get nothing.
   - A failed submit notice rolls back the submission.
6. Docs updates.

## Verification
- `npm test`, `npm run lint`, `npx tsc --noEmit`, `npm run build`, reporting the real output
- You run `npm run test:db` against the test database
- Manual run (Playwright MCP, local dev only): lender submits → admin sees "Notifications (1)" → link opens the queue → admin rejects a listing → lender sees "Notifications (1)" → page shows reason and note → count drops to 0 → My listings link works.
