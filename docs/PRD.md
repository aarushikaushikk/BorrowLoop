# BorrowLoop: Product Requirements Document

> **Status (2026-11-20):** Nothing in this document is implemented yet. The repository is still an unmodified `create-next-app` scaffold (see `CLAUDE.md`). This PRD describes the **planned** product. Each user story becomes one or more GitHub Issues, and an issue's acceptance criteria are the source of truth for TDD tests (see `docs/testing.md`).
>
> Items marked **⚠ Needs team decision** are open questions. Don't treat them as settled until the team records a decision.
>
> Items marked **(Proposed)** are design details added while writing this PRD. They aren't part of the confirmed Project 3 proposal. They need team agreement before they count as requirements.

Related documents: `docs/architecture.md`, `docs/testing.md`, `docs/security.md`.

---

## 1. Product summary

BorrowLoop is a **free community lending platform** for university students and neighbors. Members lend each other items such as tools, textbooks, cameras, and small appliances for short periods so they don't have to buy them.

### Goals

- Make it easy to lend and borrow everyday items inside a trusted community.
- Keep listing quick and safe: a lender adds one photo and a few details, and a community admin reviews every new listing before other members see it.
- Keep communities safe through moderation, ratings, and strict privacy for messages and pickup locations.

### Non-goals (v1)

- **No payments, deposits, rental fees, or insurance.** Loans are free.
- No restriction to university email domains. Anyone with a Google account can sign in. Access to a community's data is controlled by community membership.
- *(Proposed)* No delivery or shipping. Hand-offs happen in person.
- *(Proposed)* No native mobile apps. The web app should be responsive.

---

## 2. Roles

One account can act as **both lender and borrower**. The role depends on the action: you're the lender for loans of your items and the borrower for loans you request. **Community admin** is a per-community role stored on the membership.

| Role | Responsibilities |
| --- | --- |
| **Lender** | Lists items, manages availability (blocks dates), approves or declines loan requests, confirms hand-off (pickup) and return. |
| **Borrower** | Searches for items, requests loans, picks up and returns items, rates lenders after return. |
| **Community admin** | Reviews every new listing (approve, or reject with a reason), handles user reports, manages community membership. |

---

## 3. Glossary

| Term | Meaning |
| --- | --- |
| Community | A group of members (for example, a dorm, campus, or neighborhood) whose listings are visible only to its members. |
| Listing / Item | Something a lender offers to lend. |
| Blocked dates | Date ranges a lender marks as unavailable. |
| Loan | A request by a borrower to borrow a specific item for a specific date range, and its lifecycle. |
| Open request | A "wanted" post a borrower creates when search finds no match. |
| Trust score | An aggregate of a user's ratings, shown once they have at least three ratings. |
| Listing awaiting review | A listing a lender has submitted that a community admin hasn't approved or rejected yet. Other members can't see it. |
| Flagged listing | A listing a member has reported for admin review (US-8). |

---

## 4. Release plan

### Required vs. stretch

- **Required (v1):** US-1 through US-9.
- **Optional:** US-10 (private pickup map) in Sprint 3, and the **Borrow Match agent** (see `docs/architecture.md` §9.4), which isn't assigned to a sprint.

### Sprint schedule (confirmed)

| Sprint | Dates | Required stories | Optional |
| --- | --- | --- | --- |
| Sprint 1 | Nov 19–30 | US-1, US-2, US-3 | — |
| Sprint 2 | Dec 1–7 | US-4, US-5, US-6 | — |
| Sprint 3 | Dec 8–15 | US-7, US-8, US-9 | US-10 |
| Unscheduled | — | — | Borrow Match agent |

### Ownership (confirmed for Sprint 1)

| Owner | Responsibilities |
| --- | --- |
| Pranav | US-1, US-3, CI/CD, Claude Code setup |
| Aarushi | US-2, database and Prisma schema coordination, Cloudinary, task board |

Ownership for Sprint 2 and Sprint 3 hasn't been assigned yet. ⚠ Needs team decision.

---

## 5. User stories and acceptance criteria

Conventions:
- "Member" means a user with an **active membership** in the relevant community.
- Every acceptance criterion that involves access control must be enforced **on the server** (see `docs/security.md`).

### Sprint 1 (Nov 19–30): Foundation and listings

#### US-1: Google sign-in and community membership (Required · Owner: Pranav)

> As a student or neighbor, I want to sign in with Google and join my community so that I see only listings from people I share a community with.

**Acceptance criteria**
1. Users sign in with Google (Auth.js + Google OAuth). No other sign-in method in v1.
2. Unauthenticated users who request any protected page are **redirected to sign-in**. Unauthenticated calls to protected Server Actions or route handlers are rejected.
3. Users see **only listings from communities where they are active members**. Listings from other communities never show up in pages, search results, AI results, or API responses. *(Proposed)* Requests for them by ID behave as not found.
4. Non-admin users who request community admin pages receive **403 Forbidden**. This is checked on the server.
5. Registration is **not** restricted to university email domains.

**⚠ Needs team decision**
- How users join a community: invite code or link, admin approval of join requests, or both.
- Whether a user can belong to **multiple communities** in v1 and, if so, how they switch between them.
- How the first admin of a community is created.

#### US-2: Photo listing with admin review (Required · Owner: Aarushi)

> As a lender, I want to upload a photo and fill in my listing details so that a community admin can approve it and members can borrow it.

**Change (2026-12-06):** the Claude API is removed from the app (API credits). Lenders fill in listings by hand, and a community admin reviews **every** new listing before other members can see it. Design: `docs/design/US2DESIGN.md`. Issue #7 holds the acceptance criteria below.

**Acceptance criteria**
1. Given a JPEG or PNG **under 5 MB**, when uploaded, it is stored in Cloudinary and the lender gets an **empty details form** (title, category, condition, description). **No AI service is called.** The server checks the type by inspecting the file content, not only the declared MIME type or extension.
2. Given a file that isn't a JPEG or PNG, is empty or corrupt, or is 5 MB or larger, when uploaded, it is **rejected with a clear error** and nothing is sent to Cloudinary.
3. Given valid details, when the lender saves, the listing is **held for review** (not visible to other members), its **submission time is recorded**, and the lender sees "awaiting review, usually within 24 hours". Status and owner are never taken from the form.
4. Given a community admin, when they open the admin page, they see that community's listings awaiting review, **oldest first**, with photo, details, lender name, and time waiting. Listings from other communities never appear.
5. Given a listing waiting **more than 24 hours**, the queue marks it "Waiting over 24h". **Nothing is ever published automatically.**
6. Given a listing awaiting review, when an admin **approves** it, it becomes visible to community members, and the admin and time are recorded.
7. Given a listing awaiting review, when an admin **rejects** it, they must pick a **reason** (and add a note for "Other"; notes are at most 500 characters). The listing is archived, and the admin, time, reason, and note are recorded. **The decision is final**: the listing can't be edited or reviewed again.
8. Given a user who isn't an admin of that community, when they open the queue or call approve/reject, access is denied. **Admins may review their own listings** for now; the record shows it because the reviewer is the owner.
9. Given a lender, when they open **"My listings"**, they see only their own listings in that community, labelled awaiting review (with submission time), live, or not approved (with the **reason and note**).

**Notifications (#57, added 2026-12-08):** in-app only (D16). A community's admins are notified when a listing is submitted for review, and the lender is notified when it's approved or rejected (with the reason and note). They appear on `/notifications`, with an unread count in the nav. See `docs/architecture.md` §11a.

**Listings awaiting review on the item page (#58, added 2026-12-09):** the lender can open their own listing awaiting review on the item page (with a banner) and block or unblock dates on it, and can open their own rejected listing read-only, with the reason and note. Everyone else, admins included, still gets not-found for any listing that isn't live. The item page also shows the listing's photos.

**Decided (2026-12-06)**
- Prohibited items (team decision, #7): weapons (including replicas and ammunition), drugs (including paraphernalia), alcohol and tobacco (including vapes), prescription medication, hazardous items, adult content, and ID or personal documents. These are rejection reasons, alongside "Photo unclear", "Details incomplete or inaccurate", and "Other".
- Every new listing is hidden from other members until an admin approves it. There is no automated safety check, so its failure mode no longer applies.

**⚠ Needs team decision**
- The fixed lists of categories and conditions.
- Maximum number of photos per listing.

#### US-3: Availability (Required · Owner: Pranav)

> As a lender, I want to block dates when my item isn't available so that borrowers only request dates I can actually lend it.

**Acceptance criteria**
1. Lenders can add and remove **blocked date ranges** on their own items only.
2. Borrowers see blocked dates **and** dates reserved by approved loans as **unavailable**.
3. Borrowers can't submit a loan request that overlaps unavailable dates. This is enforced on the server, not only in the date picker.
4. Start date must be on or before end date. *(Proposed)* Dates in the past can't be newly blocked or requested.

**⚠ Needs team decision**
- Date granularity: whole days (proposed) or time slots.
- Time zone rules. The proposal is to store calendar dates (no time), interpreted in the community's time zone.
- Whether a lender can block dates that overlap an already approved loan.

### Sprint 2 (Dec 1–7): Borrowing

Owners for Sprint 2 stories: ⚠ not yet assigned.

#### US-4: Natural-language search (Required)

> As a borrower, I want to describe what I need in plain language, such as "a drill for this Saturday", so that I can find available items without browsing categories.

**Acceptance criteria**
1. Borrowers enter a plain-language need, optionally including dates.
2. The server first **retrieves candidates from the database**, limited to the borrower's communities, active listings, items not owned by the borrower, and items available for the requested dates. **Claude then ranks** those candidates and gives a short **explanation for each match**. See `docs/architecture.md` §9.2.
3. Results only ever include items from the retrieved candidate set. Claude can't introduce items, and items the borrower can't access never appear.
4. When no available item matches, the borrower can create an **open request** describing what they need. Members of the same community can see it.
5. When an open request is created, **lenders in the borrower's community are notified**. Notifications never go to anyone outside that community.
6. *(Proposed)* If Claude is unavailable, search falls back to non-AI keyword results without explanations.

**Decided 2026-12-12 (#10, D18): no AI.** The Claude API was removed on 2026-12-06 (US-2, #7), so criteria 2, 3, and 6 change:
- Matching uses keywords plus a small hand-written synonym table (for example, "hang shelves" finds drills, stud finders, and levels). Dates are read from the text ("this Saturday", "Dec 20", "this weekend") or from the date fields.
- Each match gets a one-line reason built from what matched, such as `Title matches "drill" (for "hang shelves") · Free Dec 19, 2026`.
- Results come only from the database query, which is scoped to the borrower's community, published listings they don't own, and items free on the requested dates. There's no AI to fall back from.

Plan: `docs/design/US4PLAN.md`.

**Decided**
- ~~How notifications are delivered.~~ **Decided 2026-12-08 (D16, #57):** in-app, through the `/notifications` page. Open requests add their own notification type (`OPEN_REQUEST_POSTED`).
- ~~Who counts as a "community lender" for notifications.~~ **Decided 2026-12-12 (#10):** every member of the community except the requester.
- ~~When open requests expire.~~ **Decided 2026-12-12 (#10):** the day after the requested end date, or 14 days after posting if there are no dates. The requester can also close one.

#### US-5: Loan requests (Required)

> As a borrower, I want to request an item for specific dates, and as a lender I want to approve or decline requests.

**Acceptance criteria**
1. A borrower can request an item for a date range from an active listing in their community.
2. The server **rejects requests that overlap an approved loan** or blocked dates for that item.
3. **Users cannot borrow their own items.**
4. **Approval reserves the dates.** Approval is rejected if another loan was approved for overlapping dates in the meantime. *(Proposed)* The check must be safe against concurrent approvals.
5. **Declining keeps the dates available.** A declined request reserves nothing.
6. Only the item's lender can approve or decline.

**⚠ Needs team decision**
- Whether several pending (Requested) loans may overlap. The proposal is yes. When one is approved, the others that overlap are automatically declined or left for the lender to decline.
- Maximum loan length and how far ahead loans can be booked.

#### US-6: Loan lifecycle (Required)

> As a lender and borrower, I want clear loan states so we both know where a loan stands.

**Acceptance criteria**
1. The server enforces this state machine. Any other transition is rejected.

   ```
   Requested ──approve──▶ Approved ──pickup──▶ PickedUp ──return──▶ Returned
       │                     │
       ├──decline──▶ Declined│
       └──cancel───▶ Cancelled ◀──cancel──┘
   ```

   The states and transitions above are confirmed. The "Who" column is **(Proposed)**. It's inferred from the role descriptions and hasn't been confirmed.

   | From | To | Who (Proposed) |
   | --- | --- | --- |
   | Requested | Approved | Lender |
   | Requested | Declined | Lender |
   | Requested | Cancelled | Borrower |
   | Approved | Cancelled | Borrower (lender: ⚠ needs team decision) |
   | Approved | PickedUp | Lender confirms hand-off |
   | PickedUp | Returned | Lender confirms return |

2. `Returned`, `Declined`, and `Cancelled` are **terminal**.
3. **Due-date reminders** go to the borrower before the end date.
4. A loan is **overdue** when it's `PickedUp` and the current date is past its end date. Both participants see an **overdue indicator**. *(Proposed)* Overdue is computed, not stored as a separate state.
5. *(Proposed)* Cancelling an approved loan frees its reserved dates.

**⚠ Needs team decision**
- How reminders are delivered (in-app only, or email too) and how they're scheduled.
- Reminder timing (for example, 24 hours before the due date).
- Whether the borrower must also confirm pickup and return (two-party confirmation).

### Sprint 3 (Dec 8–15): Trust and communication

Owners for Sprint 3 stories: ⚠ not yet assigned. US-10 is optional in this sprint.

#### US-7: Ratings (Required)

> As a borrower, I want to rate lenders after a loan so the community can build trust.

**Acceptance criteria**
1. Only **participants of a loan** can rate, and only **after the loan is `Returned`**.
2. Each participant can rate **once per loan**. Duplicates are rejected on the server and by a database uniqueness constraint.
3. A user's **trust score is shown only once they have at least three ratings**. Below that, the UI shows something like "New member" or "Not enough ratings yet."
4. *(Proposed)* Ratings use a fixed scale with an optional short comment of bounded length.

**Decided (2026-12-12, #20)**
- Ratings go **both ways**: the borrower and the lender of a returned loan each rate the other once (#20: "rate the other person").
- The scale is **1–5**, score only. The `comment` column isn't used in v1.
- The trust score is the **mean** of the ratings a user received **in that community**, rounded to one decimal. It's shown from three ratings, and below that the UI shows "Not enough ratings yet". It appears on "My loans", next to the other participant.
- Ratings are **final**. They can't be edited or deleted, and there's no rating window.

#### US-8: Moderation (Required)

> As a community admin, I want to review flagged listings so that unsafe or prohibited items are handled.

**Acceptance criteria**
1. Admins see a queue of **flagged listings** (member reports) for their community only. New listings are reviewed separately, in the US-2 queue.
2. Admins can **approve** (publish or unflag) or **remove** a flagged listing.
3. The **lender is notified** of the decision.
4. **Every decision is logged.** *(Proposed)* Each log entry records the admin, decision, reason, and timestamp, and logs can't be edited through the app.
5. Only admins of that community can see the queue or act on it. Everyone else gets 403.
6. Admins handle **reports**. *(Proposed)* Members can report a listing or a user, and reports go to the same admin queue.

> **Note (2026-12-06):** US-2 (#7) already adds a listing review queue on the community admin page. Every new listing waits there for approval or rejection with a reason and note, and anything waiting over 24 hours is marked. There are no AI flags any more (the Claude API is removed). US-8 can build on this queue for member reports and membership tools. In-app notifications exist since #57 (2026-12-08); US-8's moderation outcomes add their own notification type.

**⚠ Needs team decision**
- Whether removal is a soft delete (proposed) or a hard delete.
- Whether lenders can appeal.
- Membership management actions (remove or suspend a member) and what happens to their active loans.

#### US-9: Loan chat (Required)

> As a loan participant, I want to message the other person about pickup and return.

**Acceptance criteria**
1. Each loan has one conversation. **Only the loan's borrower and lender** can read or post. Everyone else, including other community members, gets a not-found or forbidden response.
2. New messages **appear for the other participant within five seconds** without a manual reload.
3. Messages must be **1–1,000 characters** after trimming. Empty or longer messages are rejected on the server.
4. Once the loan is closed (`Returned`, `Declined`, or `Cancelled`), the chat is **read-only**.
5. Users see **unread message counts**.
6. *(Proposed)* Messages are rendered as plain text, never as HTML.

**⚠ Needs team decision**
- Delivery mechanism for the five-second requirement: polling (needs no new infrastructure) or a push mechanism. See `docs/architecture.md` §11.
- Whether admins can read chats when handling a dispute. The proposal is no in v1. If yes, access must be explicit and logged.

### Sprint 3 (Dec 8–15): Optional

#### US-10: Private pickup map (Optional)

> As a loan participant, I want to see the agreed pickup spot on a map.

**Acceptance criteria**
1. A pickup pin can be set for an **approved** loan.
2. The pin is **visible only to that loan's participants**.
3. **Exact locations are never public.** They never appear on listings, search results, AI prompts, public pages, logs, or other members' views. *(Proposed)* Listings may show at most a coarse area, such as a neighborhood name.
4. *(Proposed)* The pin is hidden once the loan is closed. Data retention ⚠ needs team decision.

**⚠ Needs team decision:** map provider (none chosen, and none should be added without team agreement), and who can set or change the pin.

### Unscheduled optional stretch

#### Borrow Match agent (Optional, no sprint assigned)

An optional conversational assistant built on the Claude Agent SDK. It helps a borrower find an item and **drafts** a loan request, but **never submits a loan without explicit user confirmation**. See `docs/architecture.md` §9.4.

**⚠ Needs team decision: Claude API removed.** The Claude API was removed from the app on 2026-12-06 (US-2, #7), and this agent depends on it.

---

## 6. Non-functional requirements

| Area | Requirement |
| --- | --- |
| Security | OWASP Top 10, with access control as the top risk. See `docs/security.md`. |
| Privacy | Community isolation. Chats and pickup locations are visible only to loan participants. |
| Listing review time | Admins aim to decide each new listing within 24 hours, and the queue marks anything waiting longer. Nothing is published automatically. |
| Chat latency | Messages visible within 5 s. |
| Quality | At least 70% test coverage once tooling exists. TDD for designated stories. See `docs/testing.md`. |
| Accessibility *(Proposed)* | Keyboard-usable forms and date pickers, with alt text for item photos. |
| Responsiveness *(Proposed)* | Usable on mobile browsers. |
