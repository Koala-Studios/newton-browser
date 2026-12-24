import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";

import { temporaryRoot } from "../../scripts/prototypes/support.mjs";
import { discoverBrowserExecutable } from "../../apps/mcp-server/src/browser-runtime/browser-discovery.ts";
import { createNewtonIdentity, openProfileStore } from "../../apps/mcp-server/src/browser-runtime/profile-store.ts";
import { ownedEngineConnection } from "../../apps/mcp-server/src/browser-runtime/engine-host.ts";
import { PageExecutor } from "../../packages/driver/src/page-executor.ts";
import { SessionEngine } from "../../packages/driver/src/session-engine.ts";

// Dec 3, live check of browser.watch on a public clock page: its ads held 178 cross-site frames at once, the page
// directory's 128-frame bound threw from the frame event handler, and that fault ended every call of the session
// (pages.list, reads and the watch, which said page_closed). Frames past the bound are now left out of reads,
// which say incomplete, and the session keeps working.
const PAGE = `<!doctype html><meta charset="utf-8"><title>Many frames</title><p id="clock">0</p><div id="ads"></div>
<button onclick="document.getElementById('clock').textContent='tick'">Tick</button>
<script>for (let index = 0; index < 150; index++) { const frame = document.createElement('iframe'); frame.srcdoc = '<p>ad ' + index + '</p>'; frame.width = 20; frame.height = 20; ads.append(frame); }</script>`;

test("a page with more frames than the directory keeps degrades its reads instead of ending the session", async () => {
  const browser = discoverBrowserExecutable({ family: "chrome", env: process.env });
  if (!browser) { test.skip("Chrome is unavailable"); return; }
  const root = temporaryRoot("frame-bound");
  const store = openProfileStore(`${root.root}/identities`);
  const identity = createNewtonIdentity(store, { browserFamily: "chrome" });
  const fixture = http.createServer((_request, response) => { response.setHeader("content-type", "text/html; charset=utf-8"); response.end(PAGE); });
  await new Promise(resolve => fixture.listen(0, "127.0.0.1", resolve));
  const owned = await ownedEngineConnection({ executablePath: browser.path, browserFamily: "chrome", profileStore: store, identityId: identity.id, ephemeralIdentity: true });
  const executor = new PageExecutor(owned);
  try {
    await executor.start(`http://127.0.0.1:${fixture.address().port}/`, { timeoutMs: 20_000 });
    const engine = new SessionEngine("frame-bound", executor);
    for (const deadline = Date.now() + 10_000; Date.now() < deadline && executor.directory.frames(executor.bindPage().pageId).length < 128;) await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(executor.directory.frames(executor.bindPage().pageId).length, 128, "the directory reached its bound");
    await new Promise(resolve => setTimeout(resolve, 500));
    assert.doesNotThrow(() => executor.bindPage(), "the session still answers");
    const started = await engine.watches.start({ scope: { kind: "selector", selector: "#clock" } });
    // A role search cannot be complete with frames left out, so it is refused; a selector in the top document works.
    const receipt = await engine.submit({ commandId: 1, action: { kind: "click", target: { kind: "selector", selector: "button" } }, timeoutMs: 10_000, observe: "none" });
    assert.equal(receipt.reason, "completed", JSON.stringify(receipt));
    const result = await engine.watches.wait(started.watchId, 20_000);
    assert.deepEqual([result.state, result.added, result.removed], ["changed", ["tick"], ["0"]]);
    const observed = await engine.observe({ maxBytes: 16384 });
    assert.equal(observed.state, "incomplete", "a read says frames were left out");
    await engine.stop();
  } finally {
    await executor.close().catch(() => undefined);
    await owned.close?.().catch(() => undefined);
    fixture.close();
    root.remove();
  }
});

// Dec 3, the same clock page on 0.7.43: a watch reported each change about 20 s late. Its ad frames reload inside
// frames the directory had left out, so the directory held frames whose parent it never knew, and every read of
// the page failed (search_incomplete) until they left. Such a frame shows nothing a read can place; reads skip it.
const ORPHANS = `<!doctype html><meta charset="utf-8"><title>Orphan frames</title><p id="clock">0</p><div id="ads"></div>
<button onclick="document.getElementById('clock').textContent='tick'">Tick</button><button onclick="reloadInner()">Reload</button>
<script>for (let index = 0; index < 130; index++) { const frame = document.createElement('iframe'); frame.srcdoc = index === 129 ? '<iframe id="inner" srcdoc="<p>first</p>"></iframe>' : '<p>ad ' + index + '</p>'; frame.width = 20; frame.height = 20; ads.append(frame); }
window.reloadInner = () => { for (let index = 0; index < 5; index++) ads.firstChild.remove(); ads.lastChild.contentDocument.getElementById('inner').srcdoc = '<p>second</p>'; };</script>`;

// Time limits never run out here, and short pauses still do: a busy machine reads slowly, and that is no fault.
const UNHURRIED = { now: () => 1e9, schedule: (run, ms) => { const timer = ms > 5_000 ? undefined : setTimeout(run, ms); return () => clearTimeout(timer); } };
test("a frame whose parent the directory left out does not fail reads, so a watch reports at once", { timeout: 180_000 }, async () => {
  const browser = discoverBrowserExecutable({ family: "chrome", env: process.env });
  if (!browser) { test.skip("Chrome is unavailable"); return; }
  const root = temporaryRoot("frame-orphans");
  const store = openProfileStore(`${root.root}/identities`);
  const identity = createNewtonIdentity(store, { browserFamily: "chrome" });
  const fixture = http.createServer((_request, response) => { response.setHeader("content-type", "text/html; charset=utf-8"); response.end(ORPHANS); });
  await new Promise(resolve => fixture.listen(0, "127.0.0.1", resolve));
  const owned = await ownedEngineConnection({ executablePath: browser.path, browserFamily: "chrome", profileStore: store, identityId: identity.id, ephemeralIdentity: true });
  const executor = new PageExecutor(owned);
  try {
    await executor.start(`http://127.0.0.1:${fixture.address().port}/`, { timeoutMs: 120_000 });
    const engine = new SessionEngine("frame-orphans", executor, { clock: UNHURRIED });
    const page = executor.bindPage();
    // The page's own changes, made without a command of the engine's: how long one takes here is not what is tested.
    const press = selector => owned.wire.send("Runtime.evaluate", { expression: `document.querySelector(${JSON.stringify(selector)}).click()` }, executor.directory.route(executor.directory.binding(page, 1)));
    while (executor.directory.frames(page.pageId).length < 128) await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(executor.directory.frames(page.pageId).length, 128, "the directory reached its bound");
    await new Promise(resolve => setTimeout(resolve, 500));
    await press("button + button");
    const orphaned = () => executor.directory.frames(page.pageId).some(frame => executor.directory.owner(frame) === null);
    while (!orphaned()) await new Promise(resolve => setTimeout(resolve, 50));
    // At once means every read works while such a frame is held, not only once it has left.
    const readText = executor.readText.bind(executor), failed = new Promise((_, reject) => { executor.readText = (...args) => readText(...args).catch(error => { reject(error); throw error; }); });
    void failed.catch(() => undefined);
    const started = await engine.watches.start({ scope: { kind: "selector", selector: "#clock" } });
    await press("button");
    const result = await Promise.race([engine.watches.wait(started.watchId, 8_000), failed]);
    assert.ok(orphaned(), "the change was reported while the frame was still held");
    assert.deepEqual([result.state, result.added, result.removed], ["changed", ["tick"], ["0"]]);
    const observed = await engine.observe({ maxBytes: 16384 });
    assert.equal(observed.state, "incomplete", "a read still says frames were left out");
    await engine.stop();
  } finally {
    await executor.close().catch(() => undefined);
    await owned.close?.().catch(() => undefined);
    fixture.close();
    root.remove();
  }
});
