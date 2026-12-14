#!/usr/bin/env node
// Stop hook (#15): run the unit tests when Claude stops and report failures.
//
// - Runs `npm test` (`vitest run --project unit`), not the bare `vitest run`,
//   so the hook never touches a database (the "db" project is for humans).
// - Report only: it never blocks Claude from stopping, because a TDD RED
//   checkpoint stops with failing tests on purpose (docs/testing.md §6).
// - Passing tests print nothing.

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const MAX_FILES = 10;
const projectDir = process.env.CLAUDE_PROJECT_DIR || process.cwd();

function say(message) {
  process.stdout.write(JSON.stringify({ systemMessage: message }));
}

/** Runs the unit tests with a JSON report in a temp folder; returns the report text, or null. */
function runVitest() {
  const npm = process.platform === "win32" ? "npm.cmd" : "npm";
  const dir = mkdtempSync(path.join(os.tmpdir(), "borrowloop-stop-hook-"));
  const outputFile = path.join(dir, "report.json");
  const args = ["test", "--silent", "--", "--reporter=json", `--outputFile=${outputFile}`];
  // Node refuses to spawn npm.cmd without a shell on Windows.
  const options = { cwd: projectDir, stdio: "ignore", shell: process.platform === "win32" };
  try {
    execFileSync(npm, args, options);
  } catch {
    // Vitest exits non-zero when tests fail; the report is still written.
  }
  try {
    return readFileSync(outputFile, "utf8");
  } catch {
    return null;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function main() {
  const text = runVitest();
  let report;
  try {
    report = JSON.parse(text ?? "");
  } catch {
    say("Unit tests could not run (npm test). Run `npm test` to see why.");
    return;
  }

  const failedFiles = (report.testResults ?? [])
    .filter((file) => file.status === "failed")
    .map((file) => path.relative(projectDir, file.name).split(path.sep).join("/"));

  if ((report.numFailedTests ?? 0) === 0 && failedFiles.length === 0) return;

  const shown = failedFiles.slice(0, MAX_FILES);
  const more = failedFiles.length > shown.length ? ` …and ${failedFiles.length - shown.length} more` : "";
  say(
    `Unit tests failing: ${report.numFailedTests} failed / ${report.numTotalTests} total` +
      (shown.length > 0 ? ` in ${shown.join(", ")}${more}.` : ".") +
      " (Expected at a RED checkpoint.)",
  );
}

main();
