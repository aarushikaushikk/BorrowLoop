#!/usr/bin/env node
// PreToolUse hook (#15): stop Claude's file-edit tools from touching files
// that only a human changes (CLAUDE.md, docs/security.md):
// - `.env*` files (secrets; `.env.example` too)
// - anything under `prisma/migrations/` (migrations need human approval)
// - package-manager lock files (changed only by an approved install)
//
// It covers Edit, Write, MultiEdit and NotebookEdit. It doesn't see Bash
// redirection; the `permissions.deny` rules and the human Git workflow remain
// the backstop. Fails closed: unreadable input is denied.

import path from "node:path";

const LOCK_FILES = new Set([
  "package-lock.json",
  "npm-shrinkwrap.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "bun.lock",
  "bun.lockb",
]);

const HUMAN_ONLY = "A human edits this file (see CLAUDE.md).";

function deny(reason) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: reason,
      },
    }),
  );
  process.exit(0);
}

/** Returns why the path is protected, or null when Claude may edit it. */
function protectedReason(filePath, projectDir) {
  const absolute = path.resolve(projectDir, filePath);
  const relative = path.relative(projectDir, absolute).split(path.sep).join("/");
  const base = path.basename(absolute);

  if (base.startsWith(".env")) return `Blocked: ${relative} is an environment file (.env*). ${HUMAN_ONLY}`;
  if (relative === "prisma/migrations" || relative.startsWith("prisma/migrations/")) {
    return `Blocked: ${relative} is under prisma/migrations/. ${HUMAN_ONLY}`;
  }
  if (LOCK_FILES.has(base)) return `Blocked: ${relative} is a lock file. ${HUMAN_ONLY}`;
  return null;
}

async function readStdin() {
  let data = "";
  for await (const chunk of process.stdin) data += chunk;
  return data;
}

async function main() {
  let input;
  try {
    input = JSON.parse(await readStdin());
  } catch {
    deny("Blocked: the protect-files hook could not read its input, so the edit is refused.");
  }

  const toolInput = input?.tool_input ?? {};
  const filePath = toolInput.file_path ?? toolInput.notebook_path;
  if (typeof filePath !== "string" || filePath === "") process.exit(0);

  const projectDir = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
  const reason = protectedReason(filePath, projectDir);
  if (reason) deny(reason);
}

await main();
