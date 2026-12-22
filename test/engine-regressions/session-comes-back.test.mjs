import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { temporaryRoot } from "../../scripts/prototypes/support.mjs";
import { discoverBrowserExecutable } from "../../apps/mcp-server/src/browser-runtime/browser-discovery.ts";
import { createNewtonIdentity, openProfileStore } from "../../apps/mcp-server/src/browser-runtime/profile-store.ts";
import { EngineHost, ownedEngineConnection } from "../../apps/mcp-server/src/browser-runtime/engine-host.ts";
import { handleEngineMcp } from "../../apps/mcp-server/src/engine-mcp.ts";

// Dec 22: clients keep their server for days, so sessions nobody stopped kept a browser each; and a broken link ended a
// session for good although its page was still there.
const caller = host => { let id = 0; return async (name, args) => JSON.parse((await handleEngineMcp(host, { jsonrpc: "2.0", id: ++id, method: "tools/call", params: { name, arguments: args } }, { signal: new AbortController().signal }, { rerouteTools: true })).result.content.at(-1).text); };
const until = async (check, ms = 8000) => { const end = performance.now() + ms; while (performance.now() < end) { if (check()) return true; await new Promise(resolve => setTimeout(resolve, 20)); } return false; };

test("an unused session gives its browser back and returns signed in at its page", { timeout: 60_000 }, async () => {
  const temp = temporaryRoot("session-comes-back");
  const server = http.createServer((req, res) => {
    if (req.url === "/in") res.setHeader("set-cookie", "who=me; Path=/; HttpOnly");
    res.setHeader("content-type", "text/html");
    res.end(`<!doctype html><title>${/who=me/.test(req.headers.cookie ?? "") ? "signed in" : "signed out"}</title><input id=note aria-label=Note><button onclick="document.title='pressed'">Go</button>`);
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = `http://localhost:${server.address().port}`, store = openProfileStore(`${temp.root}/identities`);
  let running = 0, launched = 0;
  const host = new EngineHost(async () => {
    const connection = await ownedEngineConnection({ executablePath: discoverBrowserExecutable({ family: "chrome" }).path, browserFamily: "chrome", profileStore: store, identityId: createNewtonIdentity(store, { browserFamily: "chrome" }).id, ephemeralIdentity: true });
    running++; launched++;
    return { ...connection, async close() { await connection.close(); running--; } };
  });
  host.idleMs = 700;
  const call = caller(host);
  try {
    const { sessionId } = await call("browser.session.start", { url: `${base}/in` });
    const act = (commandId, action) => call("browser.act", { sessionId, command: { commandId, action } });
    assert.equal((await act(1, { kind: "navigate", url: `${base}/home` })).reason, "completed");
    // Something typed is not thrown away at the first quiet moment.
    await act(2, { kind: "fill", target: { kind: "selector", selector: "#note" }, value: "draft" });
    await new Promise(resolve => setTimeout(resolve, 1500));
    assert.equal(running, 1, "a page holding a draft stays open");
    await act(3, { kind: "clear", target: { kind: "selector", selector: "#note" } });
    assert.ok(await until(() => running === 0), "the browser is closed");
    assert.equal(host.list()[0].nextCommandId, 4, "the session itself is still there");

    const refused = await act(4, { kind: "click", target: { kind: "semantic", role: "button", name: "Go" } });
    assert.equal(refused.errorCode, "page_reopened");
    assert.equal(refused.nextCommandId, 4);
    assert.match(refused.detail, /Nothing was pressed/u);
    const seen = await call("browser.observe", { sessionId });
    assert.equal(seen.observation?.title, "signed in", JSON.stringify(seen));
    assert.equal((await act(4, { kind: "click", target: { kind: "semantic", role: "button", name: "Go" } })).reason, "completed");
    assert.ok(await until(() => running === 0));
    assert.equal((await act(5, { kind: "navigate", url: `${base}/next` })).reason, "completed", "going to an address needs no look first");
    assert.ok(await until(() => running === 0));
    assert.equal((await call("browser.session.stop", { sessionId })).state, "closed", "a session whose browser is closed can be stopped");
    assert.deepEqual([running, launched, host.list().length], [0, 3, 0]);
  } finally { await host.close(); server.closeAllConnections(); server.close(); temp.remove(); }
});

/** An operator's browser with one tab, whose link can break. */
function operatorBrowser() {
  const state = { url: "about:blank", tabs: new Set([7]), attached: [], links: [], reachable: true, pressed: 0 };
  let next = 7;
  const connect = async request => {
    const tabId = request.tabId ?? next++; const link = new AbortController();
    state.tabs.add(tabId); state.attached.push(request.tabId === undefined ? "new" : tabId); state.links.push(link);
    if (request.tabId === undefined) state.url = "about:blank";
    return { rootTargetId: `tab_${tabId}`, epoch: `epoch${state.links.length}`, claimGeneration: 1, borrowedTab: true, signal: link.signal, close: async () => {}, wire: { onEvent: () => () => {}, async send(method, params) {
      if (link.signal.aborted) throw new Error("connection_lost");
      if (method === "Target.attachToTarget") return { sessionId: `tab_${tabId}` };
      if (method === "Page.navigate") { state.url = params.url; return {}; }
      if (method === "Page.getFrameTree") return { frameTree: { frame: { id: "frame", loaderId: state.url, url: state.url } } };
      if (method === "Accessibility.getFullAXTree") return { nodes: [] };
      return {};
    } } };
  };
  const discover = async () => ({ mode: "existing", available: state.reachable, trust: "untrusted_page_content", incomplete: false, ...(state.reachable ? { connectionId: "c", instanceId: "i" } : { errorCode: "adapter_unavailable" }), tabs: state.reachable ? [...state.tabs].map(tabId => ({ tabId, title: "", url: state.url, claimed: false })) : [] });
  const host = new EngineHost(async () => { throw new Error("owned"); }, connect, discover);
  host.idleMs = 60_000;
  return { state, host, call: caller(host) };
}

test("a session whose link broke takes its own tab back by itself", { timeout: 30_000 }, async () => {
  const { state, host, call } = operatorBrowser();
  try {
    const { sessionId } = await call("browser.session.start", { mode: "existing", target: { kind: "new_tab", instanceId: "i", url: "https://example.test/a" } });
    state.links[0].abort(new Error("connection_lost"));
    assert.ok(await until(() => state.attached.length === 2), "without waiting for a call");
    assert.deepEqual(state.attached, ["new", 7]);
    assert.equal((await call("browser.observe", { sessionId })).errorCode, undefined, "the page never left, so there is nothing to say");
  } finally { await host.close(); }
});

test("a session pushed out by another waits for its next call; one whose tab is gone opens its page again and says so", { timeout: 30_000 }, async () => {
  const { state, host, call } = operatorBrowser();
  try {
    const { sessionId } = await call("browser.session.start", { mode: "existing", target: { kind: "new_tab", instanceId: "i", url: "https://example.test/a" } });
    state.links[0].abort(new Error("connection_retired"));
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(state.attached.length, 1, "coming straight back would push out the next one");
    state.tabs.clear();
    const refused = await call("browser.act", { sessionId, command: { commandId: 1, action: { kind: "press", key: "Enter" } } });
    assert.equal(refused.errorCode, "page_reopened");
    assert.deepEqual(state.attached, ["new", "new"]);
    assert.equal(state.url, "https://example.test/a");
  } finally { await host.close(); }
});

test("a browser that cannot be reached yet does not end the session", { timeout: 30_000 }, async () => {
  const { state, host, call } = operatorBrowser();
  try {
    const { sessionId } = await call("browser.session.start", { mode: "existing", target: { kind: "new_tab", instanceId: "i", url: "https://example.test/a" } });
    state.reachable = false; state.links[0].abort(new Error("connection_lost"));
    const lost = await call("browser.observe", { sessionId });
    assert.equal(lost.errorCode, "connection_lost");
    state.reachable = true;
    assert.equal((await call("browser.observe", { sessionId })).errorCode, undefined);
    assert.deepEqual(state.attached, ["new", 7]);
  } finally { await host.close(); }
});
