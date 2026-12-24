import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { temporaryRoot } from "../../scripts/prototypes/support.mjs";
import { discoverBrowserExecutable } from "../../apps/mcp-server/src/browser-runtime/browser-discovery.ts";
import { createNewtonIdentity, openProfileStore } from "../../apps/mcp-server/src/browser-runtime/profile-store.ts";
import { ownedEngineConnection } from "../../apps/mcp-server/src/browser-runtime/engine-host.ts";
import { PageExecutor } from "../../packages/driver/src/page-executor.ts";
import { SessionEngine } from "../../packages/driver/src/session-engine.ts";

test("a click whose reading of the page fails before the press starts over and presses once", async t => {
  const browser = discoverBrowserExecutable({ family: "chrome", env: process.env });
  if (!browser) { t.skip("Chrome is unavailable"); return; }
  const root = temporaryRoot("read-lost"), server = http.createServer((_request, response) => {
    response.setHeader("content-type", "text/html; charset=utf-8");
    response.end("<!doctype html><button onclick='textContent=Number(textContent)+1'>0</button>");
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const store = openProfileStore(`${root.root}/identities`);
  const owned = await ownedEngineConnection({ executablePath: browser.path, browserFamily: "chrome", profileStore: store, identityId: createNewtonIdentity(store, { browserFamily: "chrome" }).id, ephemeralIdentity: true });
  let failAt = 0, reads = 0;
  const wire = { onEvent: listener => owned.wire.onEvent(listener), send: async (method, params, route) => {
    if (failAt && method === "Runtime.callFunctionOn" && ++reads === failAt) { failAt = 0; throw new Error("connection_failed"); }
    return owned.wire.send(method, params, route);
  } };
  const executor = new PageExecutor({ ...owned, wire });
  try {
    await executor.start(`http://127.0.0.1:${server.address().port}/`, { timeoutMs: 15_000 });
    const engine = new SessionEngine("read-lost", executor);
    for (let commandId = 1; commandId <= 2; commandId++) {
      failAt = commandId; reads = 0;
      const result = await engine.submit({ commandId, action: { kind: "click", target: { kind: "selector", selector: "button" } }, timeoutMs: 5_000, maxBytes: 8192, observe: "none" });
      assert.equal(result.reason, "completed", JSON.stringify(result));
      assert.equal(failAt, 0, "the read failed");
      assert.equal((await engine.observe({ maxBytes: 8192 })).nodes.find(node => node.role === "button").name, String(commandId));
    }
    await engine.stop();
  } finally { await executor.close().catch(() => undefined); server.closeAllConnections(); server.close(); root.remove(); }
});
