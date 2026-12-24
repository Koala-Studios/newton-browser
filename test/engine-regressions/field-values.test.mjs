import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";

import { temporaryRoot } from "../../scripts/prototypes/support.mjs";
import { discoverBrowserExecutable } from "../../apps/mcp-server/src/browser-runtime/browser-discovery.ts";
import { createNewtonIdentity, openProfileStore } from "../../apps/mcp-server/src/browser-runtime/profile-store.ts";
import { ownedEngineConnection } from "../../apps/mcp-server/src/browser-runtime/engine-host.ts";
import { PageExecutor } from "../../packages/driver/src/page-executor.ts";
import { SessionEngine } from "../../packages/driver/src/session-engine.ts";

// Checking a prefilled form took a picture: a read named its fields and not what they held.
const FORM = `<form aria-label="Product"><input aria-label="Title" value="Blue mug"><textarea aria-label="Note">${"long ".repeat(60)}</textarea>
<select aria-label="Size"><option>S<option selected>L</select><input aria-label="Stock" type="number" value="12"><input aria-label="Empty">
<div contenteditable role="textbox" aria-label="Body">Written text</div>
<input aria-label="Pass" type="password" value="hidden-1"><input aria-label="Shown pass" autocomplete="current-password" value="hidden-2">
<input aria-label="Code" autocomplete="one-time-code" value="hidden-3"><input aria-label="Card" autocomplete="section-a cc-number" value="hidden-4"></form>`;

test("a read says what each field holds, and never what a password, code or card field holds", async t => {
  const browser = discoverBrowserExecutable({ family: "chrome", env: process.env });
  if (!browser) { t.skip("Chrome is unavailable"); return; }
  const root = temporaryRoot("field-values");
  const server = http.createServer((request, response) => {
    response.setHeader("content-type", "text/html; charset=utf-8");
    response.end(request.url === "/frame" ? `<input aria-label="Framed" value="In the frame"><input aria-label="Framed card" autocomplete="cc-csc" value="hidden-5">`
      : `<!doctype html>${FORM}<iframe title="Embedded" src="http://localhost:${server.address().port}/frame"></iframe>`);
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const store = openProfileStore(`${root.root}/identities`);
  const owned = await ownedEngineConnection({ executablePath: browser.path, browserFamily: "chrome", profileStore: store, identityId: createNewtonIdentity(store, { browserFamily: "chrome" }).id, ephemeralIdentity: true });
  const executor = new PageExecutor(owned);
  try {
    await executor.start(`http://127.0.0.1:${server.address().port}/`, { timeoutMs: 15_000 });
    const engine = new SessionEngine("field-values", executor);
    const held = nodes => Object.fromEntries(nodes.filter(node => node.value !== undefined).map(node => [node.name, node.value]));
    const view = await engine.observe({ maxBytes: 32_768 });
    const form = { Title: "Blue mug", Note: `${"long ".repeat(16)}…`, Size: "L", Stock: "12", Body: "Written text" };
    assert.deepEqual(held(view.nodes), { ...form, Framed: "In the frame" });
    for (const name of ["Pass", "Shown pass", "Code", "Card", "Framed card", "Empty"]) assert.ok(view.nodes.some(node => node.name === name), name);
    const records = await engine.observe({ mode: "records", recordShape: "form", maxBytes: 32_768 });
    assert.deepEqual(held(records.records[0].fields), form);
    assert.doesNotMatch(JSON.stringify([view, records]), /hidden-|•/u);
  } finally { await executor.close(); server.closeAllConnections(); server.close(); root.remove(); }
});
