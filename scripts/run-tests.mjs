import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Skips that only mean "this platform or filesystem lacks the feature under test".
// Any other skip (a missing browser, above all) is a required check that did not run.
const PLATFORM_SKIPS = new Set([
  "Windows-specific path behavior",
  "SEA launcher on Windows",
  "script launcher on this platform",
  "macOS shortcut", "macOS temporary folder",
  "POSIX hard links",
  "symlink creation is unavailable in this environment",
  "file links unavailable",
  "temporary directory has no system directory link",
]);

const roots = ["packages/core/test", "packages/driver/test", "apps/mcp-server/test", "test"];
// NEWTON_BROWSER_TEST_PART=2/4 runs the second of four parts, which together are every file: start them side by side
// where there are cores to spare. A release round runs undivided.
const [part, parts] = (process.env.NEWTON_BROWSER_TEST_PART ?? "1/1").split("/").map(Number);
if (!(Number.isInteger(part) && Number.isInteger(parts) && part >= 1 && part <= parts)) throw new Error("NEWTON_BROWSER_TEST_PART is written 2/4");
const files = roots.flatMap(testFilesBelow).sort((left, right) => left.localeCompare(right)).filter((_, index) => index % parts === part - 1);
const required = process.env.NEWTON_BROWSER_REQUIRE_ACCEPTANCE === "1";
const tap = required ? path.join(fs.mkdtempSync(path.join(os.tmpdir(), "newton-browser-tests-")), "results.tap") : undefined;
// The tests share one process, so one that leaves something open after a failure would keep it, and whoever waits, for good.
const LIMIT_MS = 14 * 60_000;
const result = spawnSync(process.execPath, ["--test", "--test-isolation=none",
  ...(tap ? ["--test-reporter=spec", "--test-reporter-destination=stdout", "--test-reporter=tap", `--test-reporter-destination=${tap}`] : []),
  ...files], {
  cwd: process.cwd(),
  stdio: "inherit",
  timeout: LIMIT_MS,
  killSignal: "SIGKILL",
});
if (result.error?.code === "ETIMEDOUT") process.stderr.write(`stopped after ${LIMIT_MS / 60_000} minutes: a test hangs or left something open; the ✖ lines above say which failed\n`);
if (tap) {
  // Cut short, it never came to say why a test failed.
  if (result.error?.code === "ETIMEDOUT") for (const [block] of fs.readFileSync(tap, "utf8").matchAll(/^\s*not ok [\s\S]*?^\s*\.\.\.$/gmu)) process.stderr.write(`${block.slice(0, 4_000)}\n`);
  const skipped = [...fs.readFileSync(tap, "utf8").matchAll(/^\s*ok \d+ - (.*?) # SKIP ?(.*)$/gmu)]
    .filter(([, , reason]) => !PLATFORM_SKIPS.has(reason.trim()));
  fs.rmSync(path.dirname(tap), { recursive: true, force: true });
  if (skipped.length) {
    for (const [, name, reason] of skipped) process.stderr.write(`required test did not run: ${name} (${reason.trim() || "no reason"})\n`);
    process.exit(1);
  }
}
process.exit(result.status ?? 1);

function testFilesBelow(root) {
  return fs.readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const candidate = path.join(root, entry.name);
    if (entry.isDirectory()) return testFilesBelow(candidate);
    return /\.test\.(?:js|mjs|ts)$/.test(entry.name) ? [candidate] : [];
  });
}
