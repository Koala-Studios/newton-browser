import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";

import { temporaryRoot } from "../../scripts/prototypes/support.mjs";
import { discoverBrowserExecutable } from "../../apps/mcp-server/src/browser-runtime/browser-discovery.ts";
import { createNewtonIdentity, openProfileStore } from "../../apps/mcp-server/src/browser-runtime/profile-store.ts";
import { ownedEngineConnection } from "../../apps/mcp-server/src/browser-runtime/engine-host.ts";
import { PageExecutor } from "../../packages/driver/src/page-executor.ts";
import { SessionEngine } from "../../packages/driver/src/session-engine.ts";

// In a person's Chrome a page is named by its tab (`tab_12`) and not by its main frame, which a browser of ours names it by.
// Taken for a frame inside the page, the main one's navigation was awaited by nothing there.
function namedByTab(owned) {
  const tabs = new Map([[owned.rootTargetId, "tab_1"]]), real = name => [...tabs].find(([, tab]) => tab === name)?.[0] ?? name;
  const named = id => { if (typeof id !== "string") return id; if (!tabs.has(id)) tabs.set(id, `tab_${tabs.size + 1}`); return tabs.get(id); };
  const info = value => value && { ...value, ...(value.type === "page" ? { targetId: named(value.targetId) } : {}), ...(value.openerId ? { openerId: named(value.openerId) } : {}) };
  const out = params => ({ ...params, ...(params.targetInfo ? { targetInfo: info(params.targetInfo) } : {}), ...(tabs.has(params.targetId) ? { targetId: tabs.get(params.targetId) } : {}) });
  return { ...owned, rootTargetId: "tab_1", wire: {
    send: async (method, params, route) => { const reply = await owned.wire.send(method, params?.targetId ? { ...params, targetId: real(params.targetId) } : params, route);
      return reply?.targetInfos ? { ...reply, targetInfos: reply.targetInfos.map(info) } : reply?.targetInfo ? { ...reply, targetInfo: info(reply.targetInfo) } : reply; },
    onEvent: listener => owned.wire.onEvent(event => listener(event.method?.startsWith("Target.") && event.params ? { ...event, params: out(event.params) } : event)) } };
}

test("a page named by its tab is awaited when a click leaves it, so a step right after acts on the next one", { timeout: 60_000 }, async () => {
  const browser = discoverBrowserExecutable({ family: "chrome", env: process.env });
  if (!browser) { test.skip("Chrome is unavailable"); return; }
  const root = temporaryRoot("tab-named"), store = openProfileStore(`${root.root}/identities`), identity = createNewtonIdentity(store, { browserFamily: "chrome" });
  const server = http.createServer((request, response) => { response.setHeader("content-type", "text/html; charset=utf-8");
    if (request.url === "/next") setTimeout(() => response.end("<title>Next</title><h1>Next</h1><button>Same name</button>"), 600);
    else response.end(`<title>First</title><a href="/next">Open</a><button onclick="document.title='wrong page'">Same name</button><iframe srcdoc="<p>Inside</p>"></iframe>`); });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const owned = await ownedEngineConnection({ executablePath: browser.path, browserFamily: "chrome", profileStore: store, identityId: identity.id, ephemeralIdentity: true });
  const executor = new PageExecutor(namedByTab(owned));
  try {
    await executor.start(`http://127.0.0.1:${server.address().port}/`, { timeoutMs: 15_000 });
    const engine = new SessionEngine("tab-named", executor); let commandId = 0;
    const act = action => engine.submit({ commandId: ++commandId, action, timeoutMs: 15_000, maxBytes: 16384, observe: "none" });
    const title = async () => (await executor.send(executor.directory.binding(executor.bindPage(), 1), "Runtime.evaluate", { expression: "document.title", returnByValue: true })).result.value;
    assert.equal(executor.bindPage().pageId, "tab_1"); assert.notEqual(executor.bindPage().frameId, "tab_1");
    const button = { kind: "semantic", role: "button", name: "Same name" };
    const opened = await act({ kind: "click", target: { kind: "semantic", role: "link", name: "Open" } });
    assert.equal(opened.reason, "completed", JSON.stringify(opened));
    assert.deepEqual([opened.steps[0].navigation?.state, opened.steps[0].navigation?.inFrame], ["started", undefined], JSON.stringify(opened.steps));
    const pressed = await act({ kind: "click", target: button });
    assert.equal(pressed.reason, "completed", JSON.stringify(pressed)); assert.equal(await title(), "Next");
    assert.equal((await act({ kind: "back" })).postcondition.state, "met"); assert.equal(await title(), "First");
    await act({ kind: "click", target: { kind: "semantic", role: "link", name: "Open" } });
    const back = await act({ kind: "back" });
    assert.deepEqual([back.postcondition.state, await title()], ["met", "First"], JSON.stringify(back));
  } finally { await executor.close(); server.closeAllConnections(); server.close(); root.remove(); }
});
