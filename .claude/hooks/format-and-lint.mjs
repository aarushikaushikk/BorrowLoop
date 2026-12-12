#!/usr/bin/env node
// PostToolUse hook (#15): after Claude edits a file, run Prettier and then
// `eslint --fix` on that file only. Problems ESLint can't fix go back to
// Claude as additional context. The hook never blocks and always exits 0.

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

const PRETTIER_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".mjs", ".cjs", ".json", ".css"]);
const ESLINT_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".mjs", ".cjs"]);
const SKIPPED_DIRS = ["node_modules/", "src/generated/", ".next/", "coverage/"];
const MAX_REPORTED = 20;

async function readStdin() {
  let data = "";
  for await (const chunk of process.stdin) data += chunk;
  return data;
}

function report(text) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: text },
    }),
  );
}

/** Runs a tool; returns its stdout even when it exits non-zero. */
function run(bin, args, cwd) {
  try {
    return { ok: true, stdout: execFileSync(bin, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }) };
  } catch (error) {
    return { ok: false, stdout: error.stdout ?? "", stderr: error.stderr ?? String(error) };
  }
}

function lintProblems(stdout, relative) {
  const results = JSON.parse(stdout);
  const lines = results.flatMap((result) =>
    result.messages.map((m) => `${relative}:${m.line ?? 0}:${m.column ?? 0} ${m.ruleId ?? "eslint"}: ${m.message}`),
  );
  if (lines.length === 0) return null;
  const shown = lines.slice(0, MAX_REPORTED);
  const more = lines.length > shown.length ? `\n…and ${lines.length - shown.length} more.` : "";
  return `ESLint problems that --fix could not fix:\n${shown.join("\n")}${more}`;
}

async function main() {
  let input;
  try {
    input = JSON.parse(await readStdin());
  } catch {
    return;
  }

  const filePath = input?.tool_input?.file_path;
  if (typeof filePath !== "string" || filePath === "") return;

  const projectDir = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
  const absolute = path.resolve(projectDir, filePath);
  const relative = path.relative(projectDir, absolute).split(path.sep).join("/");
  if (relative.startsWith("..") || path.isAbsolute(relative)) return;
  if (SKIPPED_DIRS.some((dir) => relative.startsWith(dir))) return;
  if (!existsSync(absolute)) return;

  const extension = path.extname(absolute).toLowerCase();
  const notes = [];

  const prettier = path.join(projectDir, "node_modules", ".bin", "prettier");
  if (PRETTIER_EXTENSIONS.has(extension) && existsSync(prettier)) {
    const result = run(prettier, ["--write", "--log-level", "warn", relative], projectDir);
    if (!result.ok) notes.push(`Prettier could not format ${relative}:\n${result.stderr.trim().slice(0, 1000)}`);
  }

  const eslint = path.join(projectDir, "node_modules", ".bin", "eslint");
  if (ESLINT_EXTENSIONS.has(extension) && existsSync(eslint)) {
    const result = run(eslint, ["--fix", "--no-warn-ignored", "--format", "json", relative], projectDir);
    try {
      const problems = lintProblems(result.stdout, relative);
      if (problems) notes.push(problems);
    } catch {
      notes.push(`ESLint could not check ${relative}:\n${(result.stderr ?? "").trim().slice(0, 1000)}`);
    }
  }

  if (notes.length > 0) report(notes.join("\n\n"));
}

// Never fail the edit because of the hook itself.
await main().catch(() => {});
