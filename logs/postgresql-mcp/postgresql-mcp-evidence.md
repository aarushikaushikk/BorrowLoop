# PostgreSQL MCP: demonstration evidence (issue #51)

The labels **Verbatim excerpt**, **Summary**, and **Annotation** are defined in [`README.md`](README.md). Every verbatim block comes from the Claude Code session that ran the demonstration on 2026-12-02. The session was read-only:

- no INSERT, UPDATE, DELETE, DDL, migrations, or EXPLAIN ANALYZE
- no maintenance or session termination
- no fixtures inserted
- no Git mutations or file changes
- no use of psql, a shell, Prisma, or repository files as database evidence

All database evidence came from the `postgres` MCP server (`@yawlabs/postgres-mcp@0.14.3`).

---

## 1. Task and MCP calls

**Task (Summary).** The developer asked for a schema and integrity review supporting US-3 (Set Availability) and US-5 (Request and Approve Loan), in five steps:

1. Verify the connection and permissions, and stop if the database or role is wrong.
2. Inspect the schema of Availability, BorrowRequest, Item, Loan, and Membership.
3. Compute aggregate integrity counts.
4. Inspect indexes and run a plain EXPLAIN.
5. Write a final report.

`pg_readonly` was required for SQL, and only aggregates and metadata could be returned.

**Tool loading.** One Claude Code `ToolSearch` call loaded the schemas of `pg_readonly`, `pg_describe_table`, `pg_table_privileges`, `pg_list_tables`, `pg_explain`, and `pg_list_schemas`. It's a harness step, not an MCP server call. `pg_list_schemas` was loaded but never called.

### Call count, reconciled from session history

| Tool | Calls | IDs used below |
| --- | --- | --- |
| `pg_readonly` | **15** | R1–R15 |
| `pg_describe_table` | 5 | D1–D5 |
| `pg_explain` | 2 | E1–E2 |
| `pg_list_tables` | 1 | L1 |
| `pg_table_privileges` | 1 | P1 |
| **Total MCP calls** | **24** | |

> **Correction.** The session's final report listed `pg_readonly` as 13 calls, which gives 22 in total. Session history shows 15 `pg_readonly` calls, in the order R1–R15 below, so the progress messages' total of 24 is the correct count. None of the 24 calls returned an error.

The session's tool list exposed 23 `postgres` tools:

- `pg_advisor`, `pg_describe_table`, `pg_explain`, `pg_health`
- `pg_index_advisor`, `pg_inspect_locks`, `pg_io_stats`, `pg_kill`
- `pg_list_extensions`, `pg_list_functions`, `pg_list_roles`, `pg_list_schemas`
- `pg_list_tables`, `pg_list_views`, `pg_query`, `pg_readonly`
- `pg_replication_status`, `pg_search_columns`, `pg_seq_scan_tables`, `pg_table_bloat`
- `pg_table_privileges`, `pg_top_queries`, `pg_unused_indexes`

That matches the 23 tools in the developer's `/mcp` screenshot. The screenshot, not this session, shows that three are labelled destructive:

- `pg_query` (Run SQL query)
- `pg_explain` (Explain query plan)
- `pg_kill` (Cancel or terminate a backend)

The remaining 20 are labelled read-only. Of the three destructive-labelled tools, the demonstration used only `pg_explain`, in E1 and E2, both with `analyze: false`. `pg_query` and `pg_kill` were never called.

## 2. Database identity (R1)

**SQL:**

```sql
SELECT current_database() AS db, current_user AS usr,
  current_setting('transaction_read_only') AS tx_ro,
  current_setting('default_transaction_read_only') AS default_tx_ro,
  current_setting('statement_timeout') AS stmt_timeout,
  split_part(version(), ' ', 2) AS pg_version
```

**Verbatim excerpt:**

```
{"rows":[{"db":"borrowloop_us3_test","usr":"borrowloop_mcp_reader","tx_ro":"on","default_tx_ro":"on","stmt_timeout":"15s","pg_version":"18.6"}], …}
```

Both identity values matched what was expected, so the review continued.

The demonstration didn't query two settings. The developer supplied these facts from setup output; MCP didn't retrieve them:

- The connection limit of 5 was verified through `pg_roles` during setup.
- The 30-second idle-in-transaction timeout was set successfully, but wasn't queried afterward.

## 3. Permissions

### 3.1 `pg_table_privileges` returned nothing (P1)

**Verbatim excerpt:** `{"rows":[]}`

**Summary.** This tool reads `information_schema.table_privileges`, which lists only table-level grants. The role has only column-level grants, so the empty result is expected. It does **not** mean there's no access. Effective privileges were checked with privilege functions instead (§3.2–§3.4).

### 3.2 Column listing hit the row cap (R2), and the recovery (R5)

**Summary.** R2 listed `has_column_privilege` (SELECT, INSERT, UPDATE) for every column of every public table. It returned `"rowCount":100,…,"truncated":true`, which is the `POSTGRES_MAX_ROWS=100` cap. The schema has 101 columns, so one `_prisma_migrations` row was cut. R5 recomputed the result as a per-table aggregate, which fits within the cap.

**R5 SQL (trimmed):**

```sql
SELECT c.relname AS table_name, count(*) AS total_cols,
  count(*) FILTER (WHERE has_column_privilege(current_user, c.oid, a.attnum, 'SELECT')) AS select_cols,
  string_agg(a.attname, ', ' ORDER BY a.attnum) FILTER (WHERE has_column_privilege(…,'SELECT')) AS selectable,
  count(*) FILTER (WHERE has_column_privilege(…,'INSERT') OR has_column_privilege(…,'UPDATE')
                      OR has_column_privilege(…,'REFERENCES')) AS write_or_ref_cols
FROM pg_class c … WHERE n.nspname='public' AND c.relkind IN ('r','p') GROUP BY c.relname ORDER BY 1
```

**Verbatim excerpt (R5, trimmed):**

```
{"table_name":"Account","total_cols":"14","select_cols":"0","selectable":null,"write_or_ref_cols":"0"},
{"table_name":"Availability","total_cols":"6","select_cols":"4","selectable":"id, itemId, startDate, endDate","write_or_ref_cols":"0"},
{"table_name":"BorrowRequest","total_cols":"9","select_cols":"6","selectable":"id, itemId, borrowerId, startDate, endDate, status","write_or_ref_cols":"0"},
{"table_name":"Item","total_cols":"11","select_cols":"4","selectable":"id, ownerId, communityId, status","write_or_ref_cols":"0"},
{"table_name":"Loan","total_cols":"11","select_cols":"8","selectable":"id, requestId, itemId, borrowerId, lenderId, startDate, endDate, status","write_or_ref_cols":"0"},
{"table_name":"Membership","total_cols":"5","select_cols":"4","selectable":"id, userId, communityId, role","write_or_ref_cols":"0"},
… {"table_name":"User","total_cols":"7","select_cols":"0","selectable":null,"write_or_ref_cols":"0"} …
```

The selectable columns add up to 4 + 6 + 4 + 8 + 4 = **26**. Every other table, including `Community`, `ItemPhoto`, `Rating`, `Report`, and `_prisma_migrations`, has 0 selectable columns.

### 3.3 Table-level privileges (R3) and other column privileges (R6)

**Summary.**

- R3 checked `has_table_privilege` for SELECT, INSERT, UPDATE, DELETE, and TRUNCATE on all 12 public tables. Every value was `false`.
- `has_any_column_privilege(…,'SELECT')` was `true` only for Availability, BorrowRequest, Item, Loan, and Membership.
- R6 queried `information_schema.column_privileges` for non-SELECT grants to the role and returned `"rows":[]`.

**Private data stays inaccessible.** Privilege inspection shows these can't be read:

- `Availability.note` and `BorrowRequest.message`
- every `User` and `Account` column

No content was retrieved from any of them.

### 3.4 Role attributes (R4), and schema, database, and sequence rights (R7)

**Verbatim excerpt (R4):**

```
{"rolname":"borrowloop_mcp_reader","rolsuper":false,"rolcreatedb":false,"rolcreaterole":false,"rolbypassrls":false,"rolinherit":false,"member_of":null}
```

**Verbatim excerpt (R7):**

```
{"schema_create":false,"schema_usage":true,"db_create":false,"db_temp":true,"writable_sequences":"0","rls_tables":"0"}
```

> **Correction.** The session's final report summarized this as "the role cannot write anything". That's too strong. `db_temp: true` (the default PUBLIC grant) lets the role use temporary objects, which the session didn't test. The accurate claim is narrower: the role has **no INSERT, UPDATE, DELETE, TRUNCATE, or REFERENCES privilege on any application table or column**, no CREATE on the schema or database, and no writable sequences.

## 4. Schema introspection

**Tables (L1, verbatim excerpt, trimmed).** The row counts are planner estimates (`reltuples`), not exact counts.

```
{"name":"Availability","type":"table","estimated_rows":3},{"name":"BorrowRequest","type":"table","estimated_rows":0},
{"name":"Item","type":"table","estimated_rows":5},{"name":"Loan","type":"table","estimated_rows":0},
{"name":"Membership","type":"table","estimated_rows":3}, … {"name":"Rating","type":"table","estimated_rows":null} …
```

**`pg_describe_table` (D1–D5) excerpt for Loan (trimmed):**

```
"primary_key":["id"],
"foreign_keys":[… {"constraint_name":"Loan_requestId_fkey","columns":["requestId"],"foreign_table":"BorrowRequest", …,"validated":true,"enforced":true,"has_period":false}],
"constraints":[],
"indexes":[… {"name":"Loan_itemId_startDate_idx","definition":"CREATE INDEX \"Loan_itemId_startDate_idx\" ON public.\"Loan\" USING btree (\"itemId\", \"startDate\")", …},
           {"name":"Loan_requestId_key","definition":"CREATE UNIQUE INDEX \"Loan_requestId_key\" …","is_unique":true, …}]
```

**Summary across D1–D5, R8, R9, and R10:**

| Table | PK | Foreign keys (R9 delete rule) | Unique | CHECK / EXCLUDE | Date columns | Status column |
| --- | --- | --- | --- | --- | --- | --- |
| Availability | `id` text | itemId → Item (CASCADE) | — | none | `startDate`, `endDate`: `date` NOT NULL | — |
| BorrowRequest | `id` | itemId → Item, borrowerId → User (CASCADE) | — | none | `date` NOT NULL | `BorrowRequestStatus`, default PENDING |
| Item | `id` | ownerId → User, communityId → Community (CASCADE) | — | none | — | `ItemStatus`, default DRAFT |
| Loan | `id` | requestId → BorrowRequest; itemId → Item; borrowerId and lenderId → User (all **RESTRICT**) | `requestId` | none | `date` NOT NULL | `LoanStatus`, default ACTIVE |
| Membership | `id` | userId → User, communityId → Community (CASCADE) | `(userId, communityId)` | none | — | `role` only (`CommunityRole`). **No status column** |

All foreign keys use ON UPDATE CASCADE and are `validated: true, enforced: true`.

**Enums (R8, verbatim excerpt):**

```
{"enum_type":"BorrowRequestStatus","labels":"PENDING, APPROVED, DECLINED, CANCELLED"},
{"enum_type":"CommunityRole","labels":"MEMBER, ADMIN"},
{"enum_type":"ItemStatus","labels":"DRAFT, PENDING_REVIEW, PUBLISHED, ARCHIVED"},
{"enum_type":"LoanStatus","labels":"ACTIVE, RETURNED, OVERDUE, CANCELLED"}, …
```

**Triggers and extensions (R10, verbatim excerpt):** `{"user_triggers":"0","btree_gist_installed":"0","extensions":"plpgsql"}`

**Indexes relevant to overlap queries:**

- `Availability(itemId, startDate)`
- `Loan(itemId, startDate)`, `Loan(borrowerId)`, `Loan(lenderId)`, unique `Loan(requestId)`
- `BorrowRequest(itemId, status)`, `BorrowRequest(borrowerId)`
- `Item(communityId, status)`, `Item(ownerId)`
- `Membership(communityId)`

> **Annotation: live evidence vs. session context.** Everything in this section comes from the live database. The session report also compared it with `docs/architecture.md` and `docs/PRD.md`. Those documents were **already in the session's context as project instructions**. They weren't re-read, and they aren't database evidence. The comparison found four differences from that proposal:
>
> - Requests live in `BorrowRequest`, and a `Loan` exists only after approval.
> - `OVERDUE` is a stored `LoanStatus`, where the proposal computes it.
> - `PUBLISHED` is used where the proposal says `ACTIVE`.
> - `Membership` has no status column.

## 5. Aggregate counts and integrity checks

Overlap uses inclusive ranges: `a.startDate <= b.endDate AND b.startDate <= a.endDate`, counting each pair once (`a.id < b.id`). Active loans are those with status `ACTIVE` or `OVERDUE`. Every query used only granted columns.

**Row counts (R11, verbatim excerpt):**

```
{"tbl":"Availability","status":"(all)","n":"3"},{"tbl":"BorrowRequest","status":"(total)","n":"0"},
{"tbl":"Item","status":"PUBLISHED","n":"5"},{"tbl":"Loan","status":"(total)","n":"0"},
{"tbl":"Membership","status":"ADMIN","n":"1"},{"tbl":"Membership","status":"MEMBER","n":"2"}
```

**Violation checks (R12, verbatim excerpt):**

```
{"avail_reversed":"0","br_reversed":"0","loan_reversed":"0","avail_overlap_pairs":"0","loan_active_overlap_pairs":"0",
 "br_self_borrow":"0","loan_self_borrow":"0","items_with_blocks":"2"}
```

**Loan vs. request consistency (R13, verbatim excerpt):**

```
{"loans_total":"0","item_mismatch":"0","borrower_mismatch":"0","date_mismatch":"0","request_not_approved":"0","lender_not_item_owner":"0","any_inconsistency":"0"}
```

**Extra checks (R14, verbatim excerpt):**

```
{"approved_requests_without_loan":"0","items_owner_not_member":"0","br_borrower_not_member":"0","block_vs_active_loan_overlaps":"0"}
```

### Check inventory

> **Correction.** The session report's opening summary said "none of the 11 requested integrity checks found a violation". The 11 requested items are actually **4 aggregate counts plus 7 violation checks**. The session also ran **7 extra metrics: 2 counts and 5 violation checks**.

| # | Check | Kind | Source | Result |
| --- | --- | --- | --- | --- |
| 1 | Items by status | Requested count | R11 | 5 PUBLISHED |
| 2 | Availability records | Requested count | R11 | 3 |
| 3 | Borrow requests by status | Requested count | R11 | 0 (empty table) |
| 4 | Loans by status | Requested count | R11 | 0 (empty table) |
| 5 | Availability with reversed dates | Requested violation check | R12 | 0 |
| 6 | Borrow requests with reversed dates | Requested violation check | R12 | 0 (empty table) |
| 7 | Loans with reversed dates | Requested violation check | R12 | 0 (empty table) |
| 8 | Overlapping availability blocks on the same item | Requested violation check | R12 | 0 pairs |
| 9 | Overlapping active or overdue loans on the same item | Requested violation check | R12 | 0 (empty table) |
| 10 | Loans inconsistent with their request (6 sub-criteria) | Requested violation check | R13 | 0 (empty table) |
| 11 | Borrow requests where the borrower owns the item | Requested violation check | R12 | 0 (empty table) |
| 12 | Memberships by role | Extra count | R11 | 1 ADMIN, 2 MEMBER |
| 13 | Items with at least one block | Extra count | R12 | 2 |
| 14 | Loans where borrower = lender | Extra violation check | R12 | 0 (empty table) |
| 15 | Approved requests with no loan | Extra violation check | R14 | 0 (empty table) |
| 16 | Item owner not a member of the item's community | Extra violation check | R14 | 0 |
| 17 | Request borrower not a member of the item's community | Extra violation check | R14 | 0 (empty table) |
| 18 | Availability block overlapping an active loan | Extra violation check | R14 | 0 (empty table) |

**What the results show:**

- **US-3 checks (5, 8, 16):** they ran against real rows: 3 blocks across 2 items, and 5 items. That's a very small sample.
- **US-5 checks:** `BorrowRequest` and `Loan` are **empty**, so every US-5 check returns 0 because there are no rows. **That isn't evidence that US-5 behaves correctly at runtime.** Checking that needs application-level tests, or a database populated by the application.

## 6. Database-enforced vs. application-enforced

| Rule | Where it's enforced (live schema) |
| --- | --- |
| References between items, users, communities, requests, and loans are valid | Database (validated FKs) |
| At most one loan per request | Database (unique `Loan.requestId`) |
| One membership per user per community | Database (unique pair) |
| Status and role values limited to the enum lists | Database (enum types) |
| Required columns present | Database (NOT NULL) |
| Items or users that have loans can't be deleted | Database (Loan FKs use RESTRICT) |
| `startDate <= endDate` | Not in the database (no CHECK) |
| No overlapping blocks for one item | Not in the database |
| No overlapping active or overdue loans, including under concurrent approval | Not in the database (no EXCLUDE; `btree_gist` absent) |
| Borrower isn't the item owner; `Loan.lenderId` equals the item owner | Not in the database |
| Loan matches its approved request | Not in the database |
| Request and loan status transitions | Not in the database (no triggers) |
| Owner and borrower are members of the item's community | Not in the database |
| Dates aren't in the past | Not in the database |

> **Annotation.** A missing database constraint shows that a rule **needs** enforcement in the application. It doesn't show whether the application enforces it correctly. This review didn't inspect or test application code.

**Membership status.**

- *Removal* can be represented by deleting the `Membership` row. The FK uses CASCADE when the user or community is deleted.
- *Suspension*, or any "active" vs. "inactive" state, can't be represented because `Membership` has no status column.

> **Correction.** The session's final report listed "Membership suspended or removed" as not representable. That's only true for suspension and active status.

## 7. Query plans (E1, E2) and statistics (R15)

Both queries ran as plain EXPLAIN with `analyze: false`. They used a **dummy** item ID (`00000000-placeholder-item`) and dummy dates, so no real identifier was used and nothing was executed.

**E1 (Availability overlap), verbatim excerpt:**

```
Aggregate  (cost=1.05..1.06 rows=1 width=8)
  ->  Seq Scan on "Availability"  (cost=0.00..1.05 rows=1 width=0)
        Filter: (("startDate" <= '2026-12-07'::date) AND ("endDate" >= '2026-12-05'::date) AND ("itemId" = '00000000-placeholder-item'::text))
```

**E2 (active-loan overlap), verbatim excerpt:**

```
Aggregate  (cost=0.00..0.01 rows=1 width=8)
  ->  Seq Scan on "Loan"  (cost=0.00..0.00 rows=1 width=0)
        Filter: ((status = ANY ('{ACTIVE,OVERDUE}'::"LoanStatus"[])) AND ("startDate" <= '2026-12-07'::date) AND …)
```

**R15, verbatim excerpt:**

```
{"relname":"Availability","relpages":1,"reltuples":3,"last_analyze":null,"last_autoanalyze":"2026-11-30T04:25:41.072Z"},
{"relname":"Loan","relpages":0,"reltuples":0,"last_analyze":null,"last_autoanalyze":"2026-11-30T04:25:41.079Z"}
```

**Summary.**

- Availability is 1 page and Loan is 0 pages, so a sequential scan is the cheapest plan. The planner ignores the `(itemId, startDate)` indexes.
- The plans confirm that the queries are valid and show the filter shape. They say nothing about performance at realistic volume.
- **No benchmark was run**, and no index changes are recommended.

## 8. What PostgreSQL MCP enabled vs. manual psql

**What MCP added:**

- **Guarded reads.** `pg_readonly` wraps every statement in a read-only transaction that's always rolled back. Its statement refusals (SET, DO, COPY, and others) are taken from the tool's description. The session didn't test them.
- **Structured introspection.** One `pg_describe_table` call returned keys, `referenced_by`, constraints, indexes, and PostgreSQL 18 `enforced` flags as JSON. In psql that takes `\d+` plus catalog queries.
- **Safer EXPLAIN.** `pg_explain` accepts typed parameters and an explicit `analyze: false`.
- **Results Claude can use directly.** Results come back structured, with a row cap. Every call stays in the session record, which is what made the call count in §1 reconcilable.

**What it didn't replace:**

- Hand-written catalog SQL was still needed for column privileges, enum labels, delete rules, triggers, and statistics.
- `pg_table_privileges` couldn't show column-level grants.

## 9. Limitations, deviations, and AI disclosure

- **Small dataset.** Only US-3 rows exist, and the US-5 tables are empty (§5).
- **Truncation.** R2 was cut off at 100 rows and recovered with R5 (§3.2).
- **Empty privilege tool result.** `pg_table_privileges` returned `[]` because the grants are column-level. Privilege functions were used instead (§3.1).
- **TEMP privilege.** The role has TEMP through PUBLIC, so "no writes of any kind" isn't claimed (§3.4).
- **Settings not queried.** The demonstration didn't query the connection limit or the idle-in-transaction timeout. The developer verified the connection limit through `pg_roles` during setup. The idle timeout was set but never queried afterward (§2).
- **Final-report miscounts.** The session's final report miscounted `pg_readonly` calls and integrity checks. Both are corrected here (§1, §5).
- **Screenshots.** The `claude mcp list` and `/mcp` screenshots are held separately by the developer. They aren't in this repository.
- **No errors or workarounds.** There were no permission errors, and no restriction was bypassed.
- **AI disclosure.** The demonstration queries and report were produced by Claude Code (Claude Opus 5.5) using the PostgreSQL MCP tools. This evidence file and the README were drafted by Claude Code from that session's history without new MCP calls or database queries. The developer reviews them before committing.
