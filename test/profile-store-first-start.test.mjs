import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { temporaryRoot } from "../scripts/prototypes/support.mjs";

test("servers started together on a new computer share the one store that gets made", async () => {
  const temp = temporaryRoot("first-start"), root = path.join(temp.root, "identities"), at = Date.now() + 1_500;
  const module = new URL("../apps/mcp-server/src/browser-runtime/profile-store.ts", import.meta.url).href;
  const code = `const { openProfileStore } = await import(${JSON.stringify(module)}); while (Date.now() < ${at}); for (let round = 0; round < 40; round++) openProfileStore(${JSON.stringify(root)} + round);`;
  try {
    await Promise.all(Array.from({ length: 4 }, () => promisify(execFile)(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", code])));
    assert.equal(fs.readdirSync(temp.root).filter(name => !name.startsWith(".")).length, 40, "nothing is left beside the stores");
  } finally { temp.remove(); }
});
