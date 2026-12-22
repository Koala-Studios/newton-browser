#!/usr/bin/env node
/** Runs one test many times at once to find a race: repeat-test.mjs <file> <name pattern> [runs=24] [at once=4]. Prints each failure's first error. */
import { spawn } from "node:child_process";
const [file, pattern, runs = "24", width = "4"] = process.argv.slice(2);
if (!file || !pattern) throw new Error("repeat-test.mjs <file> <name pattern> [runs] [at once]");
let left = Number(runs), failed = 0;
const once = () => new Promise(done => {
  const child = spawn(process.execPath, ["--test", "--test-reporter=tap", `--test-name-pattern=${pattern}`, file]);
  let out = "";
  child.stdout.on("data", chunk => { out += chunk; });
  child.on("close", code => { if (code) { failed++; console.log(`--- ${(/duration_ms: \S+/.exec(out) ?? [""])[0]}\n${(/error: [\s\S]{0,900}/.exec(out) ?? [out.slice(-400)])[0]}`); } done(); });
});
await Promise.all(Array.from({ length: Number(width) }, async () => { while (left-- > 0) await once(); }));
console.log(`${Number(runs) - failed}/${runs} passed`);
process.exitCode = failed ? 1 : 0;
