# Plan: US-4 "Ask for an item in plain words" (#10)

## Context

Issue #10 (Sprint 2, assigned to Aarushi, labels `tdd`, `ai`) asks for plain-language search with dates, a one-line reason per match, and an "open request" that notifies lenders when nothing matches. The PRD's version relies on Claude for ranking and explanations, but the Claude API was removed on 2026-12-06 (D18 open). Decisions taken for this plan (2026-12-12):

- **Matching: keywords + hand-written synonyms, no AI.** Dates are parsed from the text; a small task→item synonym table makes "hang shelves" find drills, stud finders, levels. Reasons are built from what matched.
- **Open-request recipients:** every member of the community except the requester.
- **Expiry:** the day after the requested end date, or 14 days after posting if no dates; the requester can also close it.

Nothing exists yet for search or open requests. The name `BorrowRequest` is already used by US-5's per-item request, so the new model is `OpenRequest`.

## Scope

- Search runs inside one community: route `/c/[communityId]/search` (matches the existing community-scoped routes and guards).
- No new dependencies (no date-parsing library, no full-text index).

## Design

### 1. Pure domain logic (`src/server/domain/search/`, unit-tested, no I/O)
- `parse-query.ts`: `parseSearchQuery(text, today: CalendarDate) → { terms: string[]; range?: DayRange; dateError? }`.
  - Lowercase, strip punctuation and stop words ("something", "to", "a", "for", "this"…).
  - Dates: `today`, `tomorrow`, `this/next <weekday>`, `this weekend` (Sat–Sun), `YYYY-MM-DD`, `Dec 20` / `December 20`, and "from X to Y". Past dates are rejected. Date words are removed from the terms.
- `synonyms.ts`: a fixed table of phrases/words → item words and categories, e.g. `hang shelves` → `drill, stud finder, level, screwdriver` (TOOLS); `camping` → `tent, sleeping bag, stove` (OUTDOOR); `party` → `speaker, projector, chairs` (PARTY). Multi-word phrases match before single words. Keep the table small and documented; extend later.
- `expand-terms.ts`: `expandTerms(terms) → { searchWords: string[]; categories: ItemCategory[]; via: Map<word, phrase> }` (records why a word was added, for the reason line).
- `rank.ts`: `rankMatches(items, expanded) → { item, score, matchedWord, via? }[]`. Title hit > description hit > category hit; ties newest first. Cap at 20.
- `reason.ts`: `buildReason(match, range?)` → e.g. `"Cordless drill · matches "drill" (for "hang shelves") · free Sat Dec 19 – Sun Dec 20"`. Plain text, ≤ 140 chars. Use `formatDateRange` from `src/lib/dates/calendar-date.ts`.
- `open-request.ts`: `computeExpiresAt(createdAt, endDate?)`.

### 2. Validation (`src/lib/validation/search.ts`)
- `searchQuerySchema`: `q` trimmed 2–200 chars; optional `start`/`end` form dates that override parsed dates, validated by reusing `parseBlockedRange` from `src/lib/validation/availability.ts` (same rules as `parseLoanRequestDates`).
- `openRequestSchema`: description 1–500 after trim (`normalizeLineBreaks`), optional date range (same rules), strict (no `communityId`/`requesterId` accepted from the form).

### 3. Data access (`src/server/dal/`)
- `search.ts`: `searchItems(user, { communityId, words, categories, range? }, getClient = getDb)`.
  - Scoped in the query: item in the community **and** community has a membership for `user.id` (same shape as `getCommunityWithListings` in `dal/listings.ts`); `status: PUBLISHED`; `ownerId: { not: user.id }`.
  - `OR` of `title`/`description` `contains` (`mode: "insensitive"`) per word, plus `category in categories`.
  - When a range is given: `loans: { none: { status in [ACTIVE, OVERDUE], startDate ≤ end, endDate ≥ start } }` and `availability: { none: { startDate ≤ end, endDate ≥ start } }`. Mirrors the private `loadUnavailable` in `dal/loan-requests.ts`; check the exact relation names in `schema.prisma`.
  - Select only `id, title, description, category, condition, createdAt`; take ≤ 50 before ranking.
- `open-requests.ts`:
  - `createOpenRequest(user, input, getClient, notifier = prismaNotifier)`: one transaction. Confirm membership and get `communityId` from the DB, create the row with `requesterId` from the session and server-computed `expiresAt`, read `membership.findMany({ communityId, userId: { not: user.id } })`, then call `notifier.notifyMany` with `OPEN_REQUEST_POSTED`. A failing notifier rolls everything back (same pattern as `submitDraftListing` in `dal/listing-drafts.ts`).
  - `listOpenRequests(user, communityId, now)`: members only, `status: OPEN`, `expiresAt > now`, newest first, ≤ 50. Shows the description, dates and requester name (no email).
  - `closeOpenRequest(user, id)`: one conditional `updateMany` scoped to `requesterId = user.id`, `status: OPEN` and the community membership.

### 4. Schema + migration (Aarushi owns the schema; a migration needs explicit human approval before creating or running it)
- New `OpenRequest` model: `id, communityId, requesterId, description, startDate? @db.Date, endDate? @db.Date, status (OPEN | CLOSED), expiresAt, createdAt`; index `[communityId, status, expiresAt]`; relations with `onDelete: Cascade`.
- `NotificationType` gets `OPEN_REQUEST_POSTED`; `Notification` gets `openRequestId?` (FK, cascade, indexed).
- Migration name: `us4_open_requests`. Update §4 in `docs/architecture.md` to say `OpenRequest` (not `BorrowRequest`).

### 5. Notifications (reuse the #57 recipe, `docs/architecture.md` §11a)
- `src/server/notifications/notifier.ts`: make `NotificationInput` a union on `type`, with `itemId` for listing types and `openRequestId` for `OPEN_REQUEST_POSTED`; update `toRow`.
- `src/server/dal/notifications.ts`: select `openRequest { id, description, status, requester.name }`; add an `open_request_posted` branch. Don't drop rows that have no item (the current `if (!item) return []`).
- `src/app/(app)/notifications/notifications-content.tsx`: render "<name> is looking for: <description>" as plain text, linking to the community's search page.

### 6. UI (`src/app/(app)/c/[communityId]/search/`)
- `page.tsx` shell + `search-content.tsx` inside `<Suspense>`, following the existing page pattern: `connection()`, `getCommunityAccess({ level: "member" })`, `notFound()` on deny.
- Search form is a GET form (`?q=&start=&end=`), so results are shareable and need no Server Action; `searchParams` are validated with Zod.
- Results show the title (linking to `itemPathFor`), category/condition labels from `src/lib/items/labels.ts`, and the reason line.
- No results → a "Post an open request" form (description is filled in from `q`, dates from the parsed range) → `actions.ts` `postOpenRequestAction`. It follows `requestLoanAction` in `loan-requests/actions.ts`: access check outside try/catch, Zod, DAL in try/catch with a generic error, then `refresh()`.
- "Wanted in this community" list of open requests on the search page, with a Close button for the requester.
- Add a "Search" link on the community page: extend the `communityPathFor` subpath union in `src/lib/auth/routes.ts`.

## TDD workflow

Follow the team's checkpoints: **all RED tests in one checkpoint → stop for commit → GREEN → stop for commit → REFACTOR.** No coding starts until Aarushi says go.

RED tests, mapped to #10's acceptance criteria:
- **AC1:** `parseSearchQuery` ("something to hang shelves this Saturday" with a frozen `today` → terms + the Saturday range; weekend, `Dec 20`, past date, no date); `expandTerms` (hang shelves → drill, stud finder); `rankMatches` ordering; `searchItems` `where` shape (unit, mocked client).
- **AC1 DB** (`prisma/search.test.ts`): finds a drill and a stud finder free on Saturday; excludes items blocked or on an ACTIVE/OVERDUE loan that day; excludes own items, non-PUBLISHED items, and other communities' items; a non-member gets nothing.
- **AC2:** `buildReason` output for word, synonym and date cases; the page renders one reason per result (`renderToStaticMarkup`).
- **AC3:** schema tests for `openRequestSchema` (0/1/500/501 chars, strict fields); action tests (unauthenticated → redirect, invalid input → field errors); `prisma/open-requests.test.ts`: every other member of the community is notified, the requester isn't, other communities get nothing, a failing notifier rolls back, the list hides expired and closed requests, only the requester can close.
- **Notifications:** the `listNotifications` branch for `OPEN_REQUEST_POSTED`, scoped to the reader.

## Files

- **New:** `src/server/domain/search/*`, `src/lib/validation/search.ts`, `src/server/dal/search.ts`, `src/server/dal/open-requests.ts`, `src/app/(app)/c/[communityId]/search/{page.tsx,search-content.tsx,actions.ts}`, `prisma/search.test.ts`, `prisma/open-requests.test.ts`, the migration.
- **Modified:** `prisma/schema.prisma`, `src/server/notifications/notifier.ts`, `src/server/dal/notifications.ts`, `src/app/(app)/notifications/notifications-content.tsx`, `src/lib/auth/routes.ts`, the community page content, and docs: PRD US-4 (decisions + new ACs), `docs/architecture.md` §4, §9.2, D18.

## Verification

- `npm test` (unit), `npm run test:db` (run by Aarushi), `npm run lint`, `npx tsc --noEmit`, `npm run build`: report actual output at each checkpoint.
- Manual: `npm run dev`, then use the Playwright MCP against localhost. Search "something to hang shelves this Saturday" as member B, see A's drill with its reason line; block Saturday on the drill and confirm it disappears; search for something absent, post an open request, and confirm members of that community (not of others) see it on `/notifications`.

## Open items to confirm before coding

- Aarushi approves the schema change and the migration (rule in CLAUDE.md).
- Record the D18 decision (keyword + synonym matching, no AI) and the two US-4 decisions in `docs/architecture.md` §12 and the PRD.
- US-4 owner is still marked `owner:tbd` on the issue, though it's assigned to Aarushi.
