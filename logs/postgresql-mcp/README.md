# PostgreSQL MCP integration (issue #51, HW5)

Setup and evidence for connecting Claude Code to an isolated BorrowLoop test database through a third-party PostgreSQL MCP server, then using it for a read-only schema and integrity review supporting US-3 (availability) and US-5 (loan requests).

| File | Contents |
| --- | --- |
| [`postgresql-mcp-evidence.md`](postgresql-mcp-evidence.md) | The demonstration: every MCP call, the SQL, sanitized results, findings, corrections to the session's own report, and limitations |
| `README.md` (this file) | Reproducible setup, security boundary, troubleshooting, and optional cleanup |

Screenshots of `claude mcp list` and the `/mcp` menu were captured separately by the developer. They aren't in the repository.

## How to read the evidence

The evidence file uses the same labels as the other BorrowLoop evidence directories:

- **Verbatim excerpt**: copied from the session's actual tool output. The only edits are trimming, marked with `…`.
- **Summary**: a condensed description. It isn't quoted output.
- **Annotation**: review notes drafted in Claude Code from the recorded session at the author's request. They don't add evidence the session didn't produce.

Sanitization: the demonstration retrieved only aggregate counts and catalog metadata, so it returned no user IDs, emails, notes, messages, or tokens. The only item ID that appears is a dummy placeholder used in EXPLAIN. Credentials appear only as `YOUR_PASSWORD`.

---

## 1. Environment

| Component | Version |
| --- | --- |
| Host | Windows, commands run from CMD |
| Database host | WSL 2, Ubuntu |
| PostgreSQL | 18.6 (confirmed by `version()` during the demonstration) |
| Node.js / npm | 24.13.0 / 11.6.2 |
| Claude Code | 2.1.334 during the demonstration |
| MCP server | `@yawlabs/postgres-mcp@0.14.3` (third-party, MIT) |

Package links:

- npm: <https://www.npmjs.com/package/@yawlabs/postgres-mcp>
- Source repository: <https://github.com/YawLabs/postgres-mcp>
- Project page: <https://yaw.sh/mcp-servers/postgres-mcp/>

### Why this package

The PostgreSQL reference server, `@modelcontextprotocol/server-postgres`, is deprecated. npm currently reports it as *"Archived and unmaintained; no security guarantees. See https://github.com/modelcontextprotocol/servers-archived"*. `@yawlabs/postgres-mcp` is maintained and provides what this review needed:

- a `pg_readonly` tool that runs each statement in a `BEGIN READ ONLY` transaction and always rolls it back
- structured schema introspection (`pg_describe_table`)
- plain EXPLAIN with `analyze` off by default
- an `ALLOW_WRITES=0` setting and a row cap (`POSTGRES_MAX_ROWS`)

It is a third-party package. This project hasn't audited its code, and nobody has independently reviewed its security for us. The version is pinned to `0.14.3`.

### Package verification

Run from CMD before registering:

```
npm view @yawlabs/postgres-mcp@0.14.3 name version repository.url license bin
npm view @modelcontextprotocol/server-postgres deprecated
```

On 2026-12-02 the first command returned `version = '0.14.3'`, `repository.url = 'git+https://github.com/YawLabs/postgres-mcp.git'`, `license = 'MIT'`, and the `postgres-mcp` bin.

## 2. Database and role

The demonstration reuses the existing isolated database **`borrowloop_us3_test`** in WSL, the same database used for US-3 testing. No new database was created, and nothing was inserted for the demonstration.

**`borrowloop_mcp_reader`** is a dedicated login role with these settings:

- no superuser, CREATEDB, CREATEROLE, REPLICATION, or BYPASSRLS
- NOINHERIT and membership in no other roles
- connection limit of 5 (the developer verified this through `pg_roles` during setup)
- read-only transactions by default
- 15-second statement timeout
- 30-second idle-in-transaction timeout (set successfully during setup, but not queried afterward)

### Reproducible SQL

> This SQL reproduces the configuration verified in §2–§3 of the evidence file. It's a clean reconstruction, not a transcript of the original commands. The developer confirmed from the original terminal output that the timeouts and read-only default were set role-wide with `ALTER ROLE … SET`, with no `IN DATABASE` clause. Run it in `psql` inside WSL as a superuser, connected to `borrowloop_us3_test`.

```sql
CREATE ROLE borrowloop_mcp_reader
  LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT
  CONNECTION LIMIT 5;

-- Set the password interactively; it is never typed into SQL or saved in history.
\password borrowloop_mcp_reader

ALTER ROLE borrowloop_mcp_reader SET default_transaction_read_only = on;
ALTER ROLE borrowloop_mcp_reader SET statement_timeout = '15s';
ALTER ROLE borrowloop_mcp_reader SET idle_in_transaction_session_timeout = '30s';

GRANT CONNECT ON DATABASE borrowloop_us3_test TO borrowloop_mcp_reader;
GRANT USAGE ON SCHEMA public TO borrowloop_mcp_reader;

-- Exactly 26 column-level SELECT grants. No table-level grants.
GRANT SELECT ("id", "itemId", "startDate", "endDate")
  ON "Availability" TO borrowloop_mcp_reader;                                   -- 4
GRANT SELECT ("id", "itemId", "borrowerId", "startDate", "endDate", "status")
  ON "BorrowRequest" TO borrowloop_mcp_reader;                                  -- 6
GRANT SELECT ("id", "ownerId", "communityId", "status")
  ON "Item" TO borrowloop_mcp_reader;                                           -- 4
GRANT SELECT ("id", "requestId", "itemId", "borrowerId", "lenderId", "startDate", "endDate", "status")
  ON "Loan" TO borrowloop_mcp_reader;                                           -- 8
GRANT SELECT ("id", "userId", "communityId", "role")
  ON "Membership" TO borrowloop_mcp_reader;                                     -- 4
```

These columns are deliberately **not** granted:

- `Availability.note` and `BorrowRequest.message` (private text)
- `Item` title, description, and `flagReason`
- every column of `User`, `Account` (OAuth tokens), `Community`, `ItemPhoto`, `Rating`, `Report`, and `_prisma_migrations`

### Verify effective permissions

Connect as the reader (`psql -h 127.0.0.1 -U borrowloop_mcp_reader -d borrowloop_us3_test`) and run:

```sql
SELECT current_database(), current_user,
       current_setting('default_transaction_read_only'),
       current_setting('statement_timeout'),
       current_setting('idle_in_transaction_session_timeout');

SELECT rolconnlimit, rolsuper, rolinherit, rolbypassrls
FROM pg_roles WHERE rolname = current_user;

SELECT c.relname,
       count(*) FILTER (WHERE has_column_privilege(current_user, c.oid, a.attnum, 'SELECT')) AS select_cols,
       bool_or(has_table_privilege(current_user, c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE')) AS any_table_write
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
WHERE n.nspname = 'public' AND c.relkind = 'r'
GROUP BY c.relname ORDER BY 1;
```

Expected result: 4/6/4/8/4 selectable columns on the five tables, 0 everywhere else (26 in total), and `any_table_write = false` on every table.

### Windows-to-WSL connectivity

WSL 2 forwards `localhost` to Windows by default, so the MCP server, which runs on Windows through `npx`, reaches PostgreSQL at `127.0.0.1:5432`. Before registering:

1. In WSL, confirm that PostgreSQL is listening on port 5432 (`ss -ltn | grep 5432`), and that `pg_hba.conf` allows password authentication for `borrowloop_mcp_reader` from `127.0.0.1`.
2. Confirm that the reader can log in over TCP with the `psql -h 127.0.0.1 …` command above.

## 3. Register the MCP server (local scope, stdio)

From CMD in the repository root:

```
claude mcp add --transport stdio --scope local postgres -e "DATABASE_URL=postgresql://borrowloop_mcp_reader:YOUR_PASSWORD@127.0.0.1:5432/borrowloop_us3_test" -e "ALLOW_WRITES=0" -e "POSTGRES_MCP_RUNTIME=node" -e "POSTGRES_MAX_ROWS=100" -e "POSTGRES_STATEMENT_TIMEOUT_MS=15000" -- cmd /c npx -y @yawlabs/postgres-mcp@0.14.3
```

- `--scope local` stores the server, including the connection string, in Claude Code's per-user local configuration for this project, not in the repository. Never commit or share that configuration.
- Percent-encode any special characters in the password.
- `cmd /c` is needed on Windows so that `npx` resolves.
- `POSTGRES_MAX_ROWS=100` is the cap that truncated one query during the demonstration (evidence §3.2).

### Verify the connection

1. Run `claude mcp list` in CMD. It should list `postgres` as connected.
2. In an interactive Claude Code session, run `/mcp` and open `postgres` to see its tools.

The developer's `/mcp` screenshot shows **23 tools**: 20 labelled read-only and 3 labelled destructive. The three destructive-labelled tools are:

- `pg_query` (Run SQL query)
- `pg_explain` (Explain query plan)
- `pg_kill` (Cancel or terminate a backend)

The labels come from the server. Of these three, the demonstration used only `pg_explain`, always with `analyze: false`. It never called `pg_query` or `pg_kill` (evidence §1).

### Setup troubleshooting

- **Argument parsing error.** The first `claude mcp add` attempt put the server name `postgres` after the `-e` options. It failed with this error, taken from the developer's terminal output:

  ```
  Invalid environment variable format: postgres, environment variables should be added as: -e KEY1=value1 -e KEY2=value2
  ```

  Putting the server name before the `-e` options, as in the command above, fixed it.
- **Manual psql authentication retry.** The first manual `psql` login as the reader failed with `password authentication failed for user "borrowloop_mcp_reader"`. The second attempt succeeded.
- **Password reset (a separate, later event).** Before the successful MCP registration, the developer couldn't remember the reader's password. They reset it in WSL with `\password borrowloop_mcp_reader` as a superuser, and used the new password in the connection string. Neither password is recorded anywhere in this repository.

## 4. Security boundary

1. **The primary control is the database role.** PostgreSQL enforces the column-level SELECT grants, the missing write privileges, the read-only transaction default, and the timeouts, whatever the MCP server or the model sends.
2. **MCP settings are defense in depth.** `ALLOW_WRITES=0`, the `pg_readonly` rollback wrapper, and its statement filtering reduce risk. The package's own tool description says its statement checks are *"best-effort and are NOT a security boundary"*.
3. **Known residual capability.** The role has the **TEMP** privilege on the database through the default PUBLIC grant. It can't change application tables, but this means "cannot write anything at all" would be an overstatement. Revoking TEMP from PUBLIC would affect every role, so it wasn't done.
4. **Not claimed:**
   - Cluster isolation. Other databases in the same PostgreSQL cluster weren't audited.
   - An independent security review of the MCP package.
   - Protection if the local Claude Code configuration that holds the connection string is exposed.

## 5. Optional cleanup (not performed)

```
claude mcp remove postgres --scope local
```

```sql
-- as a superuser, connected to borrowloop_us3_test
DROP OWNED BY borrowloop_mcp_reader;   -- revokes its grants in this database
DROP ROLE borrowloop_mcp_reader;
```

`borrowloop_us3_test` is shared with US-3 testing. Don't drop it as part of this cleanup.
