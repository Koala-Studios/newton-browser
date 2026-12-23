import test from "node:test";
import assert from "node:assert/strict";
import { TabClaims } from "../apps/tab-adapter/src/claims.ts";
import { sessionTabs } from "../apps/tab-adapter/src/session-tabs.ts";

/** A browser whose tabs need a window, as Chrome's do; closing a window's last tab closes the window. */
function browser({ windows = 0 } = {}) {
  const open = new Map(), tabs = new Map(); let nextWindow = 1, nextTab = 1, front;
  const add = (windowId, url, active) => { const tab = { id: nextTab++, windowId, url, active }; if (active) for (const other of tabs.values()) if (other.windowId === windowId) other.active = false; tabs.set(tab.id, tab); return { ...tab }; };
  const window = (url, focused) => { const id = nextWindow++; open.set(id, true); const tab = add(id, url, true); if (focused) front = id; return { id, tabs: [tab] }; };
  for (let i = 0; i < windows; i++) window("https://person.example/", true);
  const api = {
    tabs: {
      async create({ url, active }) { if (!open.size) throw new Error("No current window"); return add([...open.keys()][0], url, active); },
      async remove(id) { const tab = tabs.get(id); if (!tab) throw new Error("no_tab"); tabs.delete(id); const rest = [...tabs.values()].filter(other => other.windowId === tab.windowId); if (!rest.length) open.delete(tab.windowId); else if (tab.active) rest[0].active = true; },
      async get(id) { const tab = tabs.get(id); if (!tab) throw new Error("no_tab"); return { ...tab }; },
    },
    windows: { async getAll() { return [...open.keys()]; }, async create({ url, focused }) { return window(url, focused); }, async get(id) { return { focused: front === id }; } },
  };
  const own = sessionTabs(api.tabs, api.windows);
  const claims = new TabClaims({ async attach() {}, async detach() {}, async sendCommand() { return {}; } }, "epoch", { tabs: own, leaveAfterMs: 20 });
  return { open, tabs, own, claims, owner: claims.bindPort(), go: id => { front = id; }, front: () => front };
}
const later = ms => new Promise(resolve => setTimeout(resolve, ms));

test("a session gets a window behind the person's work when the browser has none, and closes it", async () => {
  const { claims, own, owner, open, tabs, front } = browser();
  const token = await claims.createTab(owner, own);
  assert.equal(open.size, 1); assert.equal(front(), undefined); assert.equal(tabs.get(token.tabId).url, "about:blank");
  await claims.release(owner, token, own, true);
  assert.equal(open.size, 0);
});

test("with a window open, a session's tab opens in it, behind", async () => {
  const { claims, own, owner, open, tabs } = browser({ windows: 1 });
  const token = await claims.createTab(owner, own);
  assert.equal(open.size, 1); assert.equal(tabs.get(token.tabId).active, false);
  await claims.release(owner, token, own, true);
  assert.equal(tabs.size, 1);
});

test("a window opened for a session is left to a person only once they went to it", async () => {
  for (const [visited, left] of [[false, 0], [true, 1]]) {
    const { claims, own, owner, open, go } = browser();
    const first = await claims.createTab(owner, own), second = await claims.createTab(owner, own);
    assert.equal(open.size, 1, "the next tab goes into that window");
    assert.notEqual(first.tabId, second.tabId);
    if (visited) go([...open.keys()][0]);
    await claims.disconnect(owner); await later(120);
    assert.equal(open.size, left, `visited ${visited}`);
  }
});
