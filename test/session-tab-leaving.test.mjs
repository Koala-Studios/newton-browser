import test from "node:test";
import assert from "node:assert/strict";
import { TabClaims } from "../apps/tab-adapter/src/claims.ts";

// Dec 22: a client that ended without stopping its sessions left every tab it had opened in the operator's browser.
const settle = (ms = 0) => new Promise(resolve => setTimeout(resolve, ms));
function browser({ leaveAfterMs = 40, active = [] } = {}) {
  const removed = [], detached = [], open = new Set([5]); let next = 7;
  const tabs = { async create() { open.add(next); return { id: next++ }; }, async remove(tabId) { if (!open.delete(tabId)) throw new Error("no_tab"); removed.push(tabId); }, async get(tabId) { return { active: active.includes(tabId) }; } };
  const authority = new TabClaims({ async attach() {}, async detach({ tabId }) { detached.push(tabId); }, async sendCommand() { return {}; } }, "epoch", { tabs, leaveAfterMs });
  return { authority, tabs, removed, detached };
}

test("a tab opened for a session closes once its connection has been gone a while; an operator tab stays", async () => {
  const { authority, tabs, removed, detached } = browser();
  const owner = authority.bindPort();
  await authority.claim(owner, 5); await authority.createTab(owner, tabs);
  await authority.disconnect(owner);
  assert.deepEqual([removed, detached], [[], [5]], "the operator's tab is released at once, the session's own waits");
  assert.equal(authority.isClaimed(7), false, "a session coming back may take it");
  await settle(90);
  assert.deepEqual(removed, [7]);
});

test("a session that comes back in time keeps its tab, and stopping it still closes the tab", async () => {
  const { authority, tabs, removed } = browser();
  const owner = authority.bindPort(), back = authority.bindPort();
  const old = await authority.createTab(owner, tabs);
  await authority.disconnect(owner);
  const token = await authority.claim(back, 7);
  await settle(90);
  assert.deepEqual(removed, [], "claimed back, it is not closed");
  await assert.rejects(authority.command(back, old, "Page.enable", {}), /stale_claim/u, "the old claim is over");
  await authority.command(back, token, "Page.enable", {});
  await authority.release(back, token, tabs);
  assert.deepEqual(removed, [7]);
});

test("a tab the person has in front is left to them", async () => {
  const { authority, tabs, removed, detached } = browser({ active: [7, 8] });
  const owner = authority.bindPort(), idle = authority.bindPort();
  await authority.createTab(owner, tabs);
  await authority.disconnect(owner); await settle(90);
  const token = await authority.createTab(idle, tabs);
  await authority.release(idle, token, tabs, true);
  assert.deepEqual([removed, detached], [[], [7, 8]]);
  const stopped = authority.bindPort(), last = browser({ active: [7] });
  const own = last.authority.bindPort();
  await last.authority.release(own, await last.authority.createTab(own, last.tabs), last.tabs);
  assert.deepEqual(last.removed, [7], "a session that is stopped closes its tab as before");
  void stopped;
});

test("a tab Chrome detached before its session ended is closed too, and an update waits for nothing", async () => {
  const { authority, tabs, removed, detached } = browser();
  const owner = authority.bindPort();
  await authority.createTab(owner, tabs); authority.detached(7);
  await authority.disconnect(owner); await settle(10);
  assert.deepEqual(removed, [7]);
  const other = authority.bindPort();
  await authority.createTab(other, tabs);
  await authority.disconnect(other); await authority.quiesce(); await settle(90);
  assert.deepEqual([removed, detached], [[7], [8]], "an update releases it open");
});
