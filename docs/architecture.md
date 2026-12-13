# BorrowLoop: Architecture

> **Status (2026-11-20): proposed architecture, not implemented.** The repository is an unmodified `create-next-app` scaffold. Today the only dependencies are `next` 16.4, `react`/`react-dom` 19.3, Tailwind CSS v4 (via `@tailwindcss/turbopack`), ESLint 9, and TypeScript. Everything else here (Prisma, Auth.js, Cloudinary, the Anthropic SDK, Zod) is **planned**. Don't write code that assumes a dependency until it's in `package.json`.
>
> Items marked **⚠ Needs team decision** are open. Record decisions in §12 before relying on them.
>
> **Confirmed** in the Project 3 proposal: the stack in §2 (with database hosting undecided), the entity list in §4, retrieval before Claude ranking for matching (§9.2), and the Borrow Match agent's three tools and its rule never to submit a loan without user confirmation (§9.4). **Everything else** in this document is **proposed**: helper names, field names, module layout, flows, and concurrency strategies. It needs team agreement (and Aarushi's, for schema matters) before implementation.
>
> Framework doc paths below are relative to `node_modules/next/dist/docs/`, unless written in full.

## Ownership (confirmed for Sprint 1)

| Owner | Architecture areas |
| --- | --- |
| Pranav | Claude Code setup, CI/CD (GitHub Actions), auth and community membership (US-1), availability (US-3) |
| Aarushi | Database and Prisma schema coordination, Cloudinary, photo-to-listing (US-2), task board |

Owners for later areas (US-4 through US-10, the Borrow Match agent) aren't assigned yet.

Related documents: `docs/PRD.md`, `docs/testing.md`, `docs/security.md`, `CLAUDE.md`.

---

## 1. Current state (implemented)

| Area | Current state (verified from repo config) |
| --- | --- |
| Framework | Next.js 16.4 App Router, `src/app/`, alias `@/*` → `./src/*` |
| Language | TypeScript, `strict: true` |
| Next config | `cacheComponents: true`, `partialPrefetching: true`, Turbopack rule routing `*.css` through `@tailwindcss/turbopack` |
| Styling | Tailwind CSS v4. Tokens are in `src/app/globals.css`. There's no `tailwind.config.*` and no PostCSS config |
| Lint | ESLint 9 flat config (`eslint-config-next` core-web-vitals + typescript) |
| App code | Template placeholder page and layout only |
| Database, auth, AI, tests, CI | **None** |

## 2. Planned stack

| Concern | Planned choice | Notes |
| --- | --- | --- |
| Framework | Next.js App Router, strict TS | Read `node_modules/next/dist/docs/` before using any framework API. This version differs from older Next.js. |
| Mutations | **Server Actions** for app forms | `node_modules/next/dist/docs/01-app/01-getting-started/07-mutating-data.md`, `node_modules/next/dist/docs/01-app/02-guides/server-actions.md` |
| HTTP endpoints | **Route handlers** for OAuth callbacks, webhooks, upload signing, polling endpoints | `node_modules/next/dist/docs/01-app/01-getting-started/15-route-handlers.md` |
| Request interception | *(Proposed)* `proxy.ts` (formerly middleware) for optimistic redirects only | `node_modules/next/dist/docs/01-app/01-getting-started/16-proxy.md`. Never the only auth check. |
| Database | PostgreSQL + Prisma ORM | ⚠ Hosting provider undecided. Schema coordination: Aarushi |
| Auth | Auth.js + Google OAuth | See also `node_modules/next/dist/docs/01-app/02-guides/authentication-with-cache-components.md` |
| Images | Cloudinary | Item photos. Owner: Aarushi |
| Validation | Zod | At every boundary |
| UI | Tailwind v4, possibly shadcn/ui | ⚠ shadcn/ui not confirmed |
| Hosting | Vercel | |
| CI/CD | GitHub Actions | Not set up yet. Owner: Pranav. Planned checks are in `docs/testing.md` §9 |

No other technologies should be added without team agreement.

The Anthropic SDK was removed on 2026-12-06 (US-2, #7): the app makes no Claude API calls. See §12 for the features that depended on it.

## 3. System overview (proposed)

```
Browser (Server Components HTML + small Client Components)
   │  form submit → Server Action          │  HTTP → Route handler
   ▼                                       ▼
┌──────────────────────── Next.js on Vercel ─────────────────────────┐
│ proxy.ts: optimistic "signed in?" redirect only                    │
│                                                                    │
│ Server Actions / Route handlers / Server Components                │
│   1. auth: requireUser()           (Auth.js session)               │
│   2. validate: Zod schema          (form data, params, bodies)     │
│   3. authorize: membership/role/ownership guard                    │
│   4. domain service (loan state machine, availability, ...)        │
│   5. data access layer (server-only, Prisma)                       │
└───────────────┬────────────────────────────────┬───────────────────┘
                ▼                                ▼
           PostgreSQL                       Cloudinary
            (Prisma)                       (item photos)
```

### Proposed module layout

> ⚠ Proposed. Confirm with the team before creating these folders.

```
src/
  app/                      # routes only: pages, layouts, route handlers, actions colocated per feature
    (auth)/sign-in/
    (app)/c/[communityId]/  # community-scoped routes
      items/ loans/ search/ admin/
    api/                    # route handlers (auth callback, polling, upload)
  server/                   # all files start with `import "server-only"`
    auth/                   # session helpers, requireUser, guards
    db/                     # Prisma client singleton
    dal/                    # data access functions, always take the authorized user
    domain/                 # pure logic: loan state machine, date overlap, trust score
    images/                 # upload validation, Cloudinary client
  lib/
    validation/             # shared Zod schemas (safe for client import, no secrets)
  components/               # UI components
```

Rules:
- Everything under `src/server/` imports `server-only` and is **never** imported by a Client Component.
- `src/server/domain/` is **pure**: no Prisma, no I/O. That keeps the state machine and overlap logic easy to unit test.
- Data access functions take the **authenticated user (or a verified context)** as a parameter and apply scoping in the query itself.

## 4. Proposed data model

> **Aarushi owns database and Prisma schema coordination.** The **entity names** below come from the confirmed proposal. The **fields, enums, constraints, and indexes are proposed** for discussion. This isn't a finalized schema. Coordinate with Aarushi before writing `schema.prisma`, and get explicit human approval before creating or running any migration.

### Entities

| Entity | Purpose | Key proposed fields | Key constraints / indexes |
| --- | --- | --- | --- |
| **User** | An account (Auth.js) | `id`, `name`, `email`, `image`, `createdAt` | `email` unique. Auth.js adapter tables (Account, Session, VerificationToken) are added according to Auth.js docs. |
| **Community** | A lending group | `id`, `name`, `slug`, `timeZone`, `joinCode?`, `createdAt` | `slug` unique |
| **Membership** | A user's membership in a community | `id`, `userId`, `communityId`, `role` (`MEMBER` \| `ADMIN`), `status` (`PENDING` \| `ACTIVE` \| `SUSPENDED` \| `REMOVED`), `joinedAt` | unique(`userId`, `communityId`) |
| **Item** | A listing | `id`, `communityId`, `ownerId`, `title`, `description`, `category`, `condition`, `status` (`DRAFT` \| `PENDING_REVIEW` \| `PUBLISHED` \| `ARCHIVED`), `flagReason?` (kept on older listings; not written since 2026-12-06), `createdAt`, `updatedAt`. Review (US-2, added 2026-12-06): `submittedAt?` (set when the lender saves; starts the review wait), `reviewedById?` (→ `User`, `onDelete: SetNull`), `reviewedAt?`, `reviewReason?` (a fixed rejection reason code), `reviewNote?` (≤ 500 chars) | index(`communityId`, `status`, `submittedAt`) for the review queue. `ownerId` must be an active member of `communityId`. |
| **ItemPhoto** | A Cloudinary photo of an item | `id`, `itemId`, `cloudinaryPublicId`, `url`, `width`, `height`, `altText`, `position` | index(`itemId`) |
| **Availability** | A lender-blocked date range | `id`, `itemId`, `startDate`, `endDate` (calendar dates, inclusive), `note?` | index(`itemId`, `startDate`) |
| **Loan** | A request and its lifecycle | `id`, `itemId`, `borrowerId`, `lenderId` (copied from item owner at request time), `communityId`, `startDate`, `endDate`, `status` (`REQUESTED` \| `APPROVED` \| `PICKED_UP` \| `RETURNED` \| `DECLINED` \| `CANCELLED`), timestamps for each transition, `pickupLat?`, `pickupLng?` (US-10, private) | index(`itemId`, `status`). App-enforced: `borrowerId ≠ lenderId`, `startDate ≤ endDate`. |
| **OpenRequest** | An open "wanted" post (US-4, #10). Creating one notifies every other member of the community. (Named `OpenRequest` because `BorrowRequest` is US-5's per-item request.) | `id`, `communityId`, `requesterId`, `description` (1–500 chars), `startDate?`, `endDate?` (`@db.Date`), `status` (`OPEN` \| `CLOSED`), `expiresAt`, `createdAt` | index(`communityId`, `status`, `expiresAt`). Expiry is computed from `expiresAt`, not stored as a status |
| **Rating** | A post-return rating (US-7 #20: both participants rate each other once, 1–5; `comment` unused in v1) | `id`, `loanId`, `raterId`, `rateeId`, `score`, `comment?`, `createdAt` | unique(`loanId`, `raterId`), index(`rateeId`). Trust score = mean per community, shown at ≥ 3 ratings (`src/server/dal/ratings.ts`) |
| **Report** | A member report and its decision log | `id`, `communityId`, `itemId?`, `reportedUserId?`, `reporterId`, `reason`, `status` (`OPEN` \| `APPROVED` \| `REMOVED` \| `DISMISSED`), `resolvedById?`, `resolvedAt?`, `resolutionNote?` | index(`communityId`, `status`) |
| **Conversation** | One chat per loan | `id`, `loanId`, `borrowerLastReadAt?`, `lenderLastReadAt?` | unique(`loanId`) |
| **Message** | A chat message | `id`, `conversationId`, `senderId`, `body` (1–1,000 chars), `createdAt` | index(`conversationId`, `createdAt`) |
| **Notification** | An in-app notice for one user (added 2026-12-08, #57; see §11a) | `id`, `userId` (recipient), `communityId`, `type` (`LISTING_SUBMITTED` \| `LISTING_APPROVED` \| `LISTING_REJECTED` \| `LOAN_REQUEST_DECLINED` \| `LOAN_DUE_TOMORROW` \| `OPEN_REQUEST_POSTED`), `itemId?`, `borrowRequestId?`, `loanId?`, `openRequestId?` (US-4), `createdAt`, `readAt?`. Points at the record it's about instead of copying content | index(`userId`, `readAt`, `createdAt`), index(`itemId`). All relations `onDelete: Cascade` |

### Relationships

```
User 1─* Membership *─1 Community
Community 1─* Item 1─* ItemPhoto
Item 1─* Availability
Item 1─* Loan *─1 User (borrower)        Loan 1─1 Conversation 1─* Message
Loan 1─* Rating (at most one per rater)
Community 1─* OpenRequest, Report
User 1─* Notification *─1 Community      Notification *─0..1 Item
```

### Open modeling questions (⚠ Needs team decision / Aarushi)

- Whether `Loan.communityId` and `lenderId` are denormalized (proposed, so queries can be scoped cheaply) or always derived via `Item`.
- Whether unread tracking uses per-participant `lastReadAt` on `Conversation` (proposed) or a separate participant table.
- Whether moderation decisions need a separate immutable audit-log entity or `Report` resolution fields are enough.
- Whether pickup location lives on `Loan` (proposed) or in a separate table with stricter access.
- How to enforce no overlapping approved loans at the database level (see §7).
- ~~Whether notifications need stored records.~~ **Decided 2026-12-08 (#57, D16):** yes. Notifications are in-app only, stored as `Notification` rows (see §11a).

## 5. Authentication

Auth.js with Google is confirmed. The approach below is proposed.

- Auth.js with the Google provider. Sessions are resolved on the server.
- **Defense in depth:**
  1. `proxy.ts` can do an **optimistic** redirect to sign-in for unauthenticated users. It's only a UX shortcut, **never** the authorization check.
  2. Every Server Component that reads protected data, every Server Action, and every route handler calls `requireUser()` (or equivalent) itself. Server Actions are publicly reachable POST endpoints, so each one authenticates on its own.
- With `cacheComponents: true`, session reads are dynamic and must sit inside `<Suspense>`. Read `node_modules/next/dist/docs/01-app/02-guides/authentication-with-cache-components.md` before implementing. **Never** cache per-user or permission-scoped data under a shared cache key.
- 403 for non-admins (US-1): Next's `forbidden()` is **experimental** and requires `experimental.authInterrupts` in `next.config.ts` (see `node_modules/next/dist/docs/01-app/03-api-reference/04-functions/forbidden.md`). ⚠ Needs team decision: enable it, or render a custom 403 another way. Changing `next.config.ts` needs human approval.

## 6. Authorization and community isolation

**Principle:** derive access from the authenticated user's memberships on the server. **Never trust client-supplied IDs** (`communityId`, `userId`, `lenderId`, `role`) for authorization.

### Guards (proposed)

| Guard | Checks | Used by |
| --- | --- | --- |
| `requireUser()` | Valid session | Everything protected |
| `requireMember(user, communityId)` | Membership exists with `status = ACTIVE` | Community pages, listings, search, open requests |
| `requireAdmin(user, communityId)` | Active membership with `role = ADMIN` | Moderation queue, membership management |
| `requireItemOwner(user, itemId)` | `item.ownerId = user.id` (and owner still an active member) | Edit item, photos, blocked dates, approve/decline |
| `requireLoanParticipant(user, loanId)` | `user.id ∈ {loan.borrowerId, loan.lenderId}` | Loan detail, chat, pickup map, ratings |

### Rules

- **Scope in the query.** Data access functions filter by the user's active community IDs, for example `where: { id, community: { memberships: { some: { userId, status: "ACTIVE" } } } }`. They never fetch by ID first and check later.
- **Not found vs. forbidden** *(proposed)*. For resources in a community the user can't access, respond as **not found**, so the existence of other communities' data isn't revealed. Use **403** for admin pages where the user is a member but not an admin (US-1).
- **Derived fields are set on the server.** `ownerId`, `borrowerId`, `lenderId`, `communityId`, `raterId`, and `senderId` come from the session and the database, never from form input.
- **AI never grants access.** No AI feature is in use. If one comes back, it only sees data the user is already authorized to see, and its output is filtered back to that set.

## 7. Availability and booking rules

Confirmed: blocked dates and approved loans show as unavailable, overlapping approved loans are rejected, and users can't borrow their own items. The date model and enforcement details below are proposed.

- **Dates are calendar dates, inclusive on both ends** (proposed. ⚠ confirm time-zone handling).
- Two ranges overlap when `a.start ≤ b.end && b.start ≤ a.end`. Put this in one pure, well-tested function in `src/server/domain/`.
- **Unavailable dates for an item** = its `Availability` blocks ∪ its loans in status `APPROVED` or `PICKED_UP`. `REQUESTED`, `DECLINED`, `CANCELLED`, and `RETURNED` loans don't block dates.
- **On request (US-5):** reject if the range overlaps unavailable dates, if the borrower owns the item, if the item isn't `ACTIVE`, or if the borrower isn't an active member of the item's community.
- **On approval:** recheck overlap **inside a database transaction**, so two overlapping requests can't both be approved at the same time.
  - ⚠ Needs team decision (Aarushi): the concurrency strategy. Options:
    1. A PostgreSQL exclusion constraint on (`itemId`, daterange) for active statuses. Strongest guarantee, but needs a hand-written SQL migration and the `btree_gist` extension.
    2. A serializable transaction, or locking the item row, before the overlap check.
  - Either option goes through a Prisma migration with explicit human approval.

## 8. Loan lifecycle

The states and transitions are confirmed (`docs/PRD.md` US-6). The actor for each transition and the implementation below are proposed.

*(Proposed)* The state machine is a **pure function** in the domain layer. Given `(currentStatus, action, actorRole)`, it returns the next status or a typed error. Server Actions call it, then persist with a conditional update (`where: { id, status: currentStatus }`) so concurrent transitions fail safely.

| From | Action | To | Actor (proposed) | Side effects |
| --- | --- | --- | --- | --- |
| REQUESTED | approve | APPROVED | lender | Overlap recheck in a transaction. Dates are reserved. |
| REQUESTED | decline | DECLINED | lender | Nothing reserved |
| REQUESTED | cancel | CANCELLED | borrower | — |
| APPROVED | cancel | CANCELLED | borrower (lender ⚠) | Dates freed |
| APPROVED | confirmPickup | PICKED_UP | lender | — |
| PICKED_UP | confirmReturn | RETURNED | lender | Ratings unlocked. Chat becomes read-only. |

- Terminal states: `RETURNED`, `DECLINED`, `CANCELLED`. The chat is read-only in all of them.
- **Overdue** = `PICKED_UP` and today (in the community time zone) is after `endDate`. It's computed, not stored.
- **Due-date reminders** are confirmed. ⚠ The scheduling mechanism (D9) needs team decision; no scheduler has been chosen. Delivery is in-app (D16, decided 2026-12-08): reminders add a `Notification` type (§11a).

## 9. AI features

The app makes no AI calls. The Claude API, the Anthropic SDK and `src/server/ai/` were removed on 2026-12-06 (US-2, #7). Photo-to-listing (formerly §9.1) is gone, and listing safety (§9.3) is now human review. US-4 matching (§9.2) was decided without AI on 2026-12-12 (D18). §9.4 describes the earlier plan and still needs a team decision. Any AI feature that comes back follows `docs/security.md` §10.

### 9.2 Natural-language matching (US-4): retrieval first, then ranking

> **Decided 2026-12-12 (D18, #10): no AI.** Plain-words search uses keywords plus a small hand-written synonym table, and builds each reason line from what matched. Plan: `docs/design/US4PLAN.md`. The steps below are the earlier Claude design, kept for reference:
>
> 1. Parse terms and dates from the text (`src/server/domain/search/`).
> 2. Widen the terms with the synonym table.
> 3. Retrieve with Prisma, scoped to the community and membership, published, not the borrower's own, and free for the dates (§7).
> 4. Rank (title > description > category, then newest), at most 20.
> 5. Build a plain-text reason per match.
>
> With no match, the borrower can post an `OpenRequest`, and every other member of that community is notified in the same transaction (§11a).

Confirmed: database retrieval and availability filtering happen before Claude ranks and explains, and lenders are notified about open requests. The step details are proposed.

1. **Parse intent.** Turn the query into structured `{ keywords[], category?, startDate?, endDate? }`. This can be done with Claude, returning Zod-validated output. Dates are re-validated on the server, and an unparseable query falls back to plain keywords.
2. **Retrieve from the database** with Prisma. Filter to the user's active communities, `status = ACTIVE`, `ownerId ≠ user.id`, and keyword/category match. Limit to a bounded candidate set (for example, 20–30 items).
3. **Filter by availability** for the requested dates (§7).
4. **Rank with Claude.** Send only the candidates' non-sensitive fields (id, title, category, condition, description). Never send owner emails, locations, or chats. Claude returns `[{ itemId, rank, explanation }]`.
5. **Validate.** Zod-parse the response, **drop any `itemId` not in the candidate set**, and truncate explanations.
6. **Fallback.** If Claude fails, return step-3 results in database order without explanations.
7. **No available match → open request.** Offer to create a `BorrowRequest`. When one is created, **notify lenders in the requester's community** (confirmed requirement).
   - Recipients are taken on the server from active memberships of the request's community. *(Proposed)* Recipients are all active members except the requester.
   - The notification includes only the request's description and dates and a link that requires sign-in and membership. It never includes the requester's email or any location.
   - Delivery is in-app (D16, decided 2026-12-08): add a `Notification` type and reference for open requests (§11a).

Claude ranks and explains. It never decides what the user is allowed to see.

### 9.3 Listing safety (US-2 / US-8)

Decided 2026-12-06 (US-2, #7; design: `docs/design/US2DESIGN.md`). There is no AI safety check: **a community admin reviews every new listing.**

- Saving a listing sets `PENDING_REVIEW` and `submittedAt`. It stays hidden from other members until an admin approves it.
- The admin page lists that community's pending listings, oldest first, and marks any waiting more than 24 hours. Missing the target never publishes anything.
- **Approve** sets `PUBLISHED`. **Reject** sets `ARCHIVED` with a fixed reason and an optional note (required for "Other", ≤ 500 chars). Both record `reviewedById` (from the session) and `reviewedAt`.
- Each decision is one conditional update scoped to the item, the community, `PENDING_REVIEW`, and an `ADMIN` membership for the session user. Non-admins, admins of other communities, admins demoted since loading the queue, and already-decided listings all match nothing, so decisions are final and races are safe.
- Admins may review their own listings for now; `reviewedById = ownerId` makes it visible.
- Lenders see each listing's state, and a rejection's reason and note, on "My listings".

### 9.4 Borrow Match agent (optional stretch)

A conversational assistant built on the **Claude Agent SDK** (⚠ verify the current SDK API before building). It exposes three tools, each running as server code **with the signed-in user's identity and guards**:

| Tool | Does | Must not |
| --- | --- | --- |
| `search_items` | Runs the §9.2 retrieval for the current user's communities | Return items outside the user's communities |
| `check_availability` | Checks a specific item and date range against §7 | Reserve anything |
| `draft_request` | Builds a **draft** loan request (item, dates, message) and returns it to the UI | Create a `Loan` |

- **The agent never submits a loan.** Submission happens only when the user clicks a confirm button in the UI, which calls the normal loan-request Server Action with all of its validation and authorization.
- Tool inputs from the model are Zod-validated. Tool outputs passed back to the model contain only data the user can already see.
- User messages and listing text are possible prompt injection. Tools can't elevate privileges because they run with the user's guards no matter what the model asks for.

## 10. Images (Cloudinary · Owner: Aarushi)

Cloudinary is confirmed. The handling below is proposed.

- Upload only after server-side validation (type by magic bytes, size < 5 MB).
- Store `publicId` and derived URLs on `ItemPhoto`. Serve transformed sizes through Cloudinary URLs.
- ⚠ Needs team decision: server-side upload (proposed, simplest to validate) or signed direct uploads through a route handler. Direct uploads need Cloudinary-side restrictions (format, size) plus server verification of the result.
- Strip EXIF metadata (it may contain GPS location). ⚠ Confirm the Cloudinary setting.
- Cloudinary secrets are server-only.

## 11. Chat (US-9)

Confirmed: participant-only access, 1–1,000 character messages, read-only chats for closed loans, unread counts, and delivery within five seconds. The implementation below is proposed.

- Messages are created by a Server Action guarded by `requireLoanParticipant`, which rejects posts when the loan is terminal and validates 1–1,000 characters with Zod after trimming.
- The five-second delivery requirement: ⚠ needs team decision. Polling a guarded route handler every few seconds needs no new infrastructure. A push or realtime service would be a new technology and needs team agreement.
- Unread count = messages from the other participant newer than the viewer's `lastReadAt`.
- Message bodies render as plain text.

### Implemented for #22 (2026-12-13)

- **The conversation is keyed by the `BorrowRequest`**, not the `Loan`. A request exists while it's pending and stays the loan's request (`Loan.requestId`) after approval, so one thread covers the whole lifecycle. This replaces the proposed `Conversation` entity. Tables: `Message` (`requestId`, `senderId`, `body`, `createdAt`) and `ConversationRead` (`requestId`, `userId`, `lastReadAt`, unique per participant).
- **Access:** the borrower or the item's owner, in the path's community, still a member. The check is in each query (`src/server/dal/messages.ts`). Community admins get no access. Every denial is the same 403 from the JSON endpoints.
- **Delivery (D8):** polling, no new infrastructure. The client polls `GET /api/c/<communityId>/requests/<requestId>/messages?after=<id>` every 3 s, one request at a time (`src/lib/chat/poller.ts`).
- **Read-only:** a declined or cancelled request, or a returned or cancelled loan. Posting locks the request and loan rows (`FOR SHARE`, parameterized `Prisma.sql`) and re-reads the state in the same transaction.
- **Unread:** messages from the other participant newer than the caller's own `ConversationRead.lastReadAt`. The marker only moves forward and only to a message of that conversation.

## 11a. Notifications (#57)

Decided 2026-12-08 (D16): **in-app only.** No email provider or other new dependency. Design: `docs/superpowers/specs/2026-12-08-notifications-design.md`.

- **Who is told what.**
  - When a lender submits a listing, every admin of that community except the lender gets `LISTING_SUBMITTED`.
  - When an admin decides, the listing's owner gets `LISTING_APPROVED` or `LISTING_REJECTED`.
- **Same transaction.** `submitDraftListing` and `reviewListing` (`src/server/dal/`) write the notifications inside the transaction that records the event, through an injected `Notifier` (`src/server/notifications/notifier.ts`). If notifying fails, the event rolls back. The conditional update still gates everything, so a second decision notifies nobody.
- **Recipients come from the database.** The community comes from the item row, admins from its `ADMIN` memberships, and the lender from `item.ownerId`. Nothing is read from client input.
- **No copied content.** A notification points at its item, and the page joins in the title, the lender's name (never an email) and, for a rejection, the final reason and note.
- **Reading** (`src/server/dal/notifications.ts`):
  - **Scope:** only the session user's notifications, and only in communities they still belong to.
  - **List:** newest first, at most 50.
  - **Mark read:** `markNotificationsRead` marks only those created up to the newest one the page showed.
- **UI:**
  - **`/notifications`:** across all of the user's communities. A client component marks them read after the page opens, never during a render (a render can happen on prefetch).
  - **"Notifications (n)" link:** on `/communities` and the community page, inside `<Suspense>`, never cached.
- **Reuse.** US-4 (open requests), US-6 (reminders) and US-8 (moderation outcomes) each add a `NotificationType` value, a nullable reference, a branch in `listNotifications`, and a call to the notifier inside their own write. Each needs a migration.

## 12. Decisions requiring team confirmation

| # | Decision | Options / proposal | Owner |
| --- | --- | --- | --- |
| D1 | PostgreSQL hosting provider | Undecided | Team |
| D2 | Final Prisma schema (§4) | Proposal above | Aarushi (database/Prisma coordination) |
| D3 | Overlap concurrency strategy | Exclusion constraint vs. transaction locking | Aarushi + team |
| D4 | Community joining and multi-community membership | Invite code / approval / both | Team |
| D5 | 403 mechanism | `forbidden()` (experimental, needs config) vs. custom | Team |
| D6 | Upload path and 5 MB body limit | **Decided 2026-12-06:** Cloudinary only, with no Claude call. Uploads go through a Server Action with `serverActions.bodySizeLimit` raised in `next.config.ts` | Aarushi (US-2, Cloudinary) + team |
| D7 | Flagged-listing visibility and safety-check failure mode | **Decided 2026-12-06:** every new listing is hidden until an admin approves it; there is no AI safety check, so no failure mode (§9.3) | Team |
| D8 | Chat delivery for ≤ 5 s | Polling (proposed) vs. realtime service | Team |
| D9 | Reminder scheduling and channel | Undecided | Team |
| D10 | Ratings direction, scale, trust score formula | **Decided 2026-12-12 (#20):** both ways, once per participant per loan, 1–5 score only, final. Trust score = mean of ratings received in the viewed community, one decimal, shown at ≥ 3 | Team (#20) |
| D11 | Map provider for US-10 | Undecided | Team |
| D12 | shadcn/ui adoption | Undecided | Team |
| D13 | Date and time-zone model | Calendar dates in community time zone (proposed) | Team |
| D14 | E2E authentication strategy | See `docs/testing.md` §5 | Team (CI/CD: Pranav) |
| D15 | Module layout (§3) | Proposal above | Team |
| D16 | Notification delivery (US-4 open requests, US-6 reminders, US-8 moderation outcomes) | **Decided 2026-12-08 (#57):** in-app only, stored as `Notification` rows (§4, §11a). No email | Aarushi (#57) |
| D17 | Owners for Sprint 2–3 stories and the Borrow Match agent | Not assigned | Team |
| D18 | US-4 matching (§9.2) and the Borrow Match agent (§9.4) | **US-4 decided 2026-12-12 (#10):** keywords + hand-written synonyms, no AI. Open requests notify every member of the community except the requester, and expire the day after their end date (or 14 days after posting without dates); the requester can close them. ⚠ The Borrow Match agent still needs a team decision | Aarushi (#10) + team |

When a decision is made, update this table and the relevant section rather than leaving the proposal text in place.
