import test from "node:test";
import assert from "node:assert/strict";
import { TabClaims } from "../apps/tab-adapter/src/claims.ts";
import { EngineHost } from "../apps/mcp-server/src/browser-runtime/engine-host.ts";

// Nov 27: three new tabs on login.tailscale.com lost their debugger right after session_start. Every act failed as an
// unknown page, and the sessions could not close the tabs they had opened.

const api = { async attach() {}, async detach() {}, async sendCommand() { return {}; } };

test("a session still closes a tab it opened after Chrome detached the debugger from it", async () => {
  const removes = [];
  const tabs = { async create() { return { id: 7 }; }, async remove(tabId) { removes.push(tabId); } };
  const authority = new TabClaims(api, "epoch");
  const owner = authority.bindPort(), other = authority.bindPort();
  const token = await authority.createTab(owner, tabs);
  authority.detached(7);
  assert.equal(authority.isClaimed(7), false, "the claim is over");
  await assert.rejects(authority.release(other, token, tabs), /stale_claim/u, "another connection cannot close it");
  await authority.release(owner, token, tabs);
  assert.deepEqual(removes, [7]);
  await assert.rejects(authority.release(owner, token, tabs), /stale_claim/u, "it is closed once");
});

test("an operator tab Chrome detached is never closed, and a tab that already closed is not closed again", async () => {
  const removes = [];
  const tabs = { async create() { return { id: 8 }; }, async remove(tabId) { removes.push(tabId); } };
  const authority = new TabClaims(api, "epoch");
  const owner = authority.bindPort();
  const operatorTab = await authority.claim(owner, 5);
  authority.detached(5);
  await assert.rejects(authority.release(owner, operatorTab, tabs), /stale_claim/u);
  const created = await authority.createTab(owner, tabs);
  authority.detached(8);
  authority.removed(8);
  await assert.rejects(authority.release(owner, created, tabs), /stale_claim/u);
  assert.deepEqual(removes, []);
});

test("stopping a session releases with close the tabs Chrome detached, and an act on one names Chrome's reason", async () => {
  const { existingPageConnection } = await import("../apps/mcp-server/src/existing-page-family.ts");
  const listeners = [], calls = [];
  const client = { hello: { capabilities: [] }, signal: new AbortController().signal, close() {},
    onEvent(listener) { listeners.push(listener); return () => {}; },
    async call(method, args) { calls.push({ method, args }); return {}; } };
  const root = { tabId: 7, epoch: "epoch", generation: 1 };
  const connection = existingPageConnection(client, root, []);
  const engineEvents = [];
  connection.wire.onEvent((event) => { engineEvents.push(event); });
  for (const listener of listeners) listener({ type: "event", token: root, event: { method: "Newton.pageClosed", params: { reason: "canceled_by_user" }, sessionId: null } });
  assert.deepEqual(engineEvents.at(-1), { method: "Target.targetDestroyed", params: { targetId: "tab_7", reason: "canceled_by_user" }, sessionId: null });
  await connection.close();
  assert.deepEqual(calls, [{ method: "release", args: { token: root, close: true } }]);
});

test("an act on a page Chrome detached fails connection_lost with the reason, not as an unknown page", async () => {
  let emit;
  const host = new EngineHost(async () => { throw Error("standalone_forbidden"); }, async () => ({
    rootTargetId: "tab_7", epoch: "epoch", claimGeneration: 1, signal: new AbortController().signal, close: async () => {},
    wire: {
      onEvent: (listener) => { emit = listener; return () => {}; },
      async send(method) {
        if (method === "Target.attachToTarget") return { sessionId: "tab_7" };
        if (method === "Page.getFrameTree") return { frameTree: { frame: { id: "tab_7", loaderId: "l1", url: "https://login.example/" } } };
        if (method === "Accessibility.getFullAXTree") return { nodes: [] };
        return {};
      },
    },
  }));
  try {
    const started = await host.start({ mode: "existing", target: { kind: "new_tab", instanceId: "epoch", url: "https://login.example/" } });
    await emit({ method: "Target.targetDestroyed", params: { targetId: "tab_7", reason: "target_closed" }, sessionId: null });
    await assert.rejects(host.select(started.sessionId, "tab_7"),
      (error) => error.code === "connection_lost" && error.detail.startsWith("Chrome detached the debugger from this tab (target_closed). If the tab is still open"));
  } finally { await host.close(); }
});
