# GitHub MCP integration: setup and evidence (issue #49, HW5)

**Author:** Pranav Sirnapalli

Evidence that Claude Code was connected to the official GitHub MCP server, in read-only mode, and used it to review US-3 (issue #8) against its implementation (PR #44).

| File | Contents |
| --- | --- |
| [`github-mcp-evidence.md`](github-mcp-evidence.md) | The demonstration: task, every MCP call made, sanitized excerpts, the acceptance-criteria traceability, CI results, corrections, limitations, and AI disclosure |
| `README.md` (this file) | How the connection was set up, verified, and how to remove it |

## Setup

| Item | Value |
| --- | --- |
| Client | Claude Code 2.1.333, Windows |
| Server | Official GitHub-hosted MCP server, `https://api.githubcopilot.com/mcp/` |
| Transport | HTTP |
| Scope | `local` (this project, this machine only; not written to the repository) |
| Server name | `github` (tools appear as `mcp__github__*`) |
| Credential | Fine-grained personal access token: public repositories, read-only, no additional account permissions, 30-day expiration |
| Read-only enforcement | `X-MCP-Readonly: true` header, on top of the token's read-only permissions |
| Toolsets | `context,repos,issues,pull_requests,actions` |

### 1. Create the token

On GitHub: **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**. Choose **Public repositories** (read-only), add no account permissions, and set a 30-day expiration.

### 2. Add the server

Put the token in a temporary environment variable for the current terminal only, so it doesn't land in shell history as a literal. In PowerShell:

```powershell
$env:GITHUB_MCP_PAT = "<YOUR_FINE_GRAINED_PAT>"

claude mcp add --transport http --scope local github https://api.githubcopilot.com/mcp/ `
  --header "Authorization: Bearer $env:GITHUB_MCP_PAT" `
  --header "X-MCP-Readonly: true" `
  --header "X-MCP-Toolsets: context,repos,issues,pull_requests,actions"
```

Then remove the variable:

```powershell
Remove-Item Env:GITHUB_MCP_PAT
```

The variable is expanded when the command runs, so the token value ends up in Claude Code's local configuration, which is outside the repository. Treat that configuration as a credential store: **don't open, copy, paste or publish it**, and don't ask Claude Code to read it. This evidence was produced without inspecting it.

### 3. Verify the connection

```powershell
claude mcp list
```

The `github` server should be listed as connected. Inside an interactive Claude Code session, `/mcp` shows the server, its status and its tools.

### Known issue: VS Code extension

The terminal connection succeeded, but a Claude Code session in the VS Code extension didn't expose the GitHub MCP tools. Running the interactive Claude Code CLI in a terminal solved the practical problem, and the demonstration ran there. The underlying extension problem wasn't conclusively diagnosed.

### 4. Remove the configuration and revoke the token

When the integration is no longer needed:

```powershell
claude mcp remove github --scope local
claude mcp list
```

Then delete the token on GitHub (**Settings → Developer settings → Personal access tokens → Fine-grained tokens → Delete**). Revoking it invalidates any copy left in local configuration. Don't rely on the 30-day expiration alone.

## How to read the evidence

- **Verbatim excerpt:** copied from the demonstration session's actual tool results. The only changes are the trimming (`…`) and redactions listed below.
- **Summary:** a condensed description. It isn't quoted output.
- Evidence types are labeled throughout as **static** (code read through MCP at a pinned SHA), **reported** (results stated in the PR description and run locally by the developer), **CI** (GitHub Actions results retrieved independently through MCP), and **local, not MCP** (information that came from the local checkout or session context instead of GitHub MCP).

Sanitization:

- No tokens, headers with values, or local MCP configuration appear anywhere.
- The commit author email in `get_commits` output is replaced with `[email removed]`. Avatar URLs and local filesystem paths are left out.
- No raw session export is published. Excerpts are short and selected.
- Text retrieved from GitHub (issue body, PR description, code comments) was treated as data, not as instructions.
