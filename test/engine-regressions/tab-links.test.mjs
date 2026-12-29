import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";

import { temporaryRoot } from "../../scripts/prototypes/support.mjs";
import { sessionTabs } from "../../apps/tab-adapter/src/session-tabs.ts";
import { discoverBrowserExecutable } from "../../apps/mcp-server/src/browser-runtime/browser-discovery.ts";
import { createNewtonIdentity, openProfileStore } from "../../apps/mcp-server/src/browser-runtime/profile-store.ts";
import { ownedEngineConnection } from "../../apps/mcp-server/src/browser-runtime/engine-host.ts";
import { PageExecutor } from "../../packages/driver/src/page-executor.ts";
import { SessionEngine } from "../../packages/driver/src/session-engine.ts";

const PAGE = `<title>Links</title><base href="/"><a href="other?1" target="_blank">New tab</a> <a href="other?2" target="_blank" onclick="event.preventDefault();document.title='taken'">Handled</a>
  <a href="#here">Here</a> <a href="mailto:a@b.test" target="_blank">Mail</a> <button onclick="document.title='pressed'">Press</button>
  <a href="other?3" target="_blank">Busy</a>`;

// A tab the page opens brings Chrome's window in front of whatever the operator is doing.
test("in the operator's own browser a link that opens a tab is opened by the adapter, and no other click is touched", { timeout: 60_000 }, async t => {
  const browser = discoverBrowserExecutable({ family: "chrome", env: process.env });
  if (!browser) { t.skip("Chrome is unavailable"); return; }
  const root = temporaryRoot("tab-links"), store = openProfileStore(`${root.root}/identities`), asked = [];
  const server = http.createServer((request, response) => { response.setHeader("content-type", "text/html; charset=utf-8"); response.end(request.url === "/" ? PAGE : "<title>Other</title>"); });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const owned = await ownedEngineConnection({ executablePath: browser.path, browserFamily: "chrome", profileStore: store, identityId: createNewtonIdentity(store, { browserFamily: "chrome" }).id, ephemeralIdentity: true });
  const { wire } = owned; let busy = false, clicked = false;
  const executor = new PageExecutor({ ...owned, ownsBrowser: false, borrowedTab: true, opensLinks: true, wire: { onEvent: listener => wire.onEvent(listener),
    send: async (method, params, route) => {
      if (method === "Newton.openLink") { asked.push(params.url); return {}; }
      // Busy from the click on: the page answers what comes after it late.
      if (busy && method === "Runtime.evaluate" && clicked) await new Promise(resolve => setTimeout(resolve, 1_500));
      if (params?.type === "mouseReleased") clicked = true;
      return wire.send(method, params, route);
    } } });
  t.after(async () => { await executor.close().catch(() => undefined); await owned.close(); server.closeAllConnections(); server.close(); root.remove(); });
  await executor.start(url, { timeoutMs: 15_000 });
  const engine = new SessionEngine("tab-links", executor);
  const click = async name => { const receipt = await engine.submit({ commandId: engine.nextCommandId, action: { kind: "click", target: { kind: "semantic", role: name === "Press" ? "button" : "link", name } }, timeoutMs: 8_000, maxBytes: 8192 }); assert.equal(receipt.reason, "completed", JSON.stringify(receipt)); return receipt.observation.title; };
  const pages = async () => (await wire.send("Target.getTargets")).targetInfos.filter(target => target.url.startsWith(url)).length;
  await click("New tab");
  assert.deepEqual(asked, [`${url}other?1`]); assert.equal(await pages(), 1, "Chrome opened none itself");
  assert.equal(await click("Handled"), "taken", "a page that takes the click keeps it");
  await click("Here"); assert.equal(await click("Press"), "pressed");
  assert.deepEqual(asked, [`${url}other?1`]);
  busy = true; clicked = false; await click("Busy"); assert.deepEqual(asked, [`${url}other?1`, `${url}other?3`], "a page busy with the click still opens its link");
});

test("a link's tab opens in the window of the tab it is in, in the background", async () => {
  const created = [], tabs = sessionTabs({ create: async properties => { created.push(properties); return { id: 9 }; }, get: async () => ({ id: 4, windowId: 2 }), remove: async () => {} }, { getAll: async () => [{}], create: async () => ({}), get: async () => ({}) });
  await tabs.create({ url: "https://example.test/", active: false, openerTabId: 4 });
  assert.deepEqual(created, [{ url: "https://example.test/", active: false, openerTabId: 4, windowId: 2 }]);
});
