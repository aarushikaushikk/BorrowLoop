#!/usr/bin/env node
/**
 * test-writer-guard: PreToolUse hook for the `test-writer` sub-agent (#25).
 *
 * Allows an Edit or Write only when the target is a `*.test.ts` / `*.test.tsx`
 * file under `src/` or `prisma/` inside the project root, reached without any
 * symlink, junction or hard link. Everything else is blocked.
 *
 * Contract (Claude Code command hooks):
 *   stdin  : the hook input JSON ({ tool_name, tool_input: { file_path }, ... })
 *   exit 0 : allow (no output)
 *   exit 2 : block; stderr carries one line `test-writer-guard: DENY <reason>`,
 *            which Claude Code shows to the agent. The reason is a fixed code
 *            and never echoes the input path.
 *
 * Fail closed: malformed, oversized, ambiguous or unexpected input, a missing
 * project root, any filesystem error and any uncaught exception all block.
 *
 * Known limits: a race between this check and the write (TOCTOU) is not
 * prevented; only Edit and Write are guarded (the agent has no other write
 * tool); file symlinks may be untested where they can't be created. This hook
 * is scoped to the test-writer agent only and is not a project-level hook.
 *
 * Node built-ins only. Never reads or writes repository file contents.
 */
import fs from "node:fs";
import path from "node:path";

const MAX_INPUT_BYTES = 1024 * 1024;
const STDIN_TIMEOUT_MS = 5000;
const ALLOWED_TOOLS = new Set(["Edit", "Write"]);
const ALLOWED_TOP_DIRS = new Set(["src", "prisma"]);
const TEST_FILE = /\.test\.tsx?$/i;
const SAFE_CHARS = /^[A-Za-z0-9._\-/()[\]@+]+$/;
const DEVICE_NAME = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const FORBIDDEN_SEGMENT = /^(\.env.*|node_modules|generated|\.next|coverage|\.git|\.claude)$/i;
const IS_WINDOWS = process.platform === "win32";

let finished = false;

function deny(reason) {
  if (finished) return;
  finished = true;
  try {
    fs.writeSync(2, `test-writer-guard: DENY ${reason}\n`);
  } catch {
    // Nothing else can be reported; the exit code still blocks.
  }
  process.exit(2);
}

function allow() {
  if (finished) return;
  finished = true;
  process.exit(0);
}

/** Case-insensitive on Windows, where file names are. */
function samePathPrefix(child, parent) {
  const a = IS_WINDOWS ? child.toLowerCase() : child;
  const b = IS_WINDOWS ? parent.toLowerCase() : parent;
  return a === b || a.startsWith(b.endsWith(path.sep) ? b : b + path.sep);
}

function lstatOrNull(p) {
  try {
    return fs.lstatSync(p);
  } catch (error) {
    if (error && (error.code === "ENOENT" || error.code === "ENOTDIR")) return null;
    throw error;
  }
}

/** A relative path inside `base`, or null if `abs` is outside it or on another drive. */
function relativeInside(base, abs) {
  const rel = path.relative(base, abs);
  if (rel === "" || path.isAbsolute(rel)) return null;
  const segments = rel.split(path.sep);
  if (segments.some((s) => s === "..")) return null;
  return segments;
}

function check(raw) {
  let input;
  try {
    input = JSON.parse(raw);
  } catch {
    return deny("malformed-json");
  }
  if (!input || typeof input !== "object" || Array.isArray(input)) return deny("malformed-input");

  const toolName = input.tool_name;
  if (typeof toolName !== "string" || !ALLOWED_TOOLS.has(toolName)) return deny("tool-not-guarded");

  const toolInput = input.tool_input;
  if (!toolInput || typeof toolInput !== "object" || Array.isArray(toolInput)) return deny("missing-tool-input");

  const filePath = toolInput.file_path;
  if (typeof filePath !== "string" || filePath.length === 0) return deny("missing-file-path");
  if (filePath.length > 1024) return deny("path-too-long");
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(filePath)) return deny("control-character");

  // Project root: required, absolute, and resolvable.
  const rootEnv = process.env.CLAUDE_PROJECT_DIR;
  if (typeof rootEnv !== "string" || rootEnv.length === 0) return deny("no-project-root");
  if (!path.isAbsolute(rootEnv)) return deny("project-root-not-absolute");
  const rawRoot = path.resolve(rootEnv);
  let realRoot;
  try {
    realRoot = fs.realpathSync.native(rawRoot);
  } catch {
    return deny("project-root-unresolvable");
  }
  if (!fs.statSync(realRoot).isDirectory()) return deny("project-root-not-directory");

  // Canonical target, relative to the root as given or as resolved.
  const abs = path.resolve(rawRoot, filePath);
  let base = rawRoot;
  let segments = relativeInside(rawRoot, abs);
  if (!segments) {
    base = realRoot;
    segments = relativeInside(realRoot, abs);
  }
  if (!segments) return deny("outside-project-root");

  // Lexical rules on the relative path.
  const rel = segments.join("/");
  if (!SAFE_CHARS.test(rel)) return deny("unsafe-character");
  for (const segment of segments) {
    if (segment === "" || segment === ".") return deny("empty-or-dot-segment");
    if (segment.endsWith(".") || segment.endsWith(" ")) return deny("trailing-dot-or-space");
    if (DEVICE_NAME.test(segment.split(".")[0])) return deny("device-name");
    if (FORBIDDEN_SEGMENT.test(segment)) return deny("forbidden-directory");
  }

  // Allowed shape: src/** or prisma/** test files, never migrations.
  if (segments.length < 2) return deny("not-under-src-or-prisma");
  if (!ALLOWED_TOP_DIRS.has(segments[0].toLowerCase())) return deny("not-under-src-or-prisma");
  if (segments[0].toLowerCase() === "prisma" && segments[1].toLowerCase() === "migrations") {
    return deny("prisma-migrations");
  }
  if (!TEST_FILE.test(segments[segments.length - 1])) return deny("not-a-test-file");

  // Links: no component from the root down may be a symlink or junction.
  let current = base;
  let deepestExisting = base;
  let targetStat = null;
  for (let i = 0; i < segments.length; i += 1) {
    current = path.join(current, segments[i]);
    const stat = lstatOrNull(current);
    if (!stat) break;
    if (stat.isSymbolicLink()) return deny("link-or-junction");
    const isLast = i === segments.length - 1;
    if (!isLast && !stat.isDirectory()) return deny("parent-not-directory");
    deepestExisting = current;
    if (isLast) targetStat = stat;
  }

  // The deepest existing component must still resolve inside the real root.
  let realDeepest;
  try {
    realDeepest = fs.realpathSync.native(deepestExisting);
  } catch {
    return deny("unresolvable-path");
  }
  if (!samePathPrefix(realDeepest, realRoot)) return deny("resolves-outside-project-root");

  // An existing target must be a regular file with a single link.
  if (targetStat) {
    if (!targetStat.isFile()) return deny("target-not-regular-file");
    if (targetStat.nlink !== 1) return deny("hard-link");
  }

  return allow();
}

function main() {
  const chunks = [];
  let size = 0;
  const timer = setTimeout(() => deny("stdin-timeout"), STDIN_TIMEOUT_MS);
  process.stdin.on("data", (chunk) => {
    size += chunk.length;
    if (size > MAX_INPUT_BYTES) {
      clearTimeout(timer);
      deny("input-too-large");
      return;
    }
    chunks.push(chunk);
  });
  process.stdin.on("error", () => {
    clearTimeout(timer);
    deny("stdin-error");
  });
  process.stdin.on("end", () => {
    clearTimeout(timer);
    if (finished) return;
    const raw = Buffer.concat(chunks).toString("utf8");
    if (raw.trim().length === 0) return deny("empty-input");
    try {
      check(raw);
    } catch {
      deny("internal-error");
    }
  });
}

try {
  main();
} catch {
  deny("internal-error");
}
