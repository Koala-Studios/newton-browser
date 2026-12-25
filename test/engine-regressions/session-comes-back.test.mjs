import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { temporaryRoot } from "../../scripts/prototypes/support.mjs";
import { discoverBrowserExecutable } from "../../apps/mcp-server/src/browser-runtime/browser-discovery.ts";
import { createNewtonIdentity, openProfileStore } from "../../apps/mcp-server/src/browser-runtime/profile-store.ts";
import { EngineHost, ownedEngineConnection } from "../../apps/mcp-server/src/browser-runtime/engine-host.ts";
import { handleEngineMcp } from "../../apps/mcp-server/src/engine-mcp.ts";
import { PageExecutor } from "../../packages/driver/dist/page-executor.js"; // the copy the host runs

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

test("a forgotten session gives its browser back whatever its page is doing", { timeout: 60_000 }, async () => {
  const temp = temporaryRoot("session-forgotten"), bound = PageExecutor.SIGN_IN_MS;
  const server = http.createServer((req, res) => {
    if (req.url === "/in") res.setHeader("set-cookie", "who=me; Path=/; HttpOnly");
    res.setHeader("content-type", "text/html");
    res.end(`<!doctype html><title>${/who=me/.test(req.headers.cookie ?? "") ? "signed in" : "signed out"}</title><button onclick="setTimeout(()=>confirm('Sure?'),50)">Ask</button><button onclick="setTimeout(()=>{for(;;);},50)">Freeze</button>`);
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = `http://localhost:${server.address().port}`, store = openProfileStore(`${temp.root}/identities`);
  const press = name => ({ kind: "click", target: { kind: "semantic", role: "button", name } });
  PageExecutor.SIGN_IN_MS = 1_000;
  try {
    // A question nobody answered, a page that hangs, and a site that was down.
    await Promise.all([press("Ask"), press("Freeze"), { kind: "navigate", url: "http://127.0.0.1:9/" }].map(async last => {
      let running = 0;
      const host = new EngineHost(async () => {
        const connection = await ownedEngineConnection({ executablePath: discoverBrowserExecutable({ family: "chrome" }).path, browserFamily: "chrome", profileStore: store, identityId: createNewtonIdentity(store, { browserFamily: "chrome" }).id, ephemeralIdentity: true });
        running++;
        return { ...connection, async close() { await connection.close(); running--; } };
      });
      host.idleMs = 700;
      const call = caller(host), what = JSON.stringify(last);
      try {
        const { sessionId } = await call("browser.session.start", { url: `${base}/in` });
        await call("browser.act", { sessionId, command: { commandId: 1, action: { kind: "navigate", url: `${base}/home` } } });
        await call("browser.act", { sessionId, command: { commandId: 2, action: last } });
        assert.ok(await until(() => running === 0, 25_000), `${what}: the browser is closed`);
        const seen = await call("browser.observe", { sessionId });
        if (last.kind === "click") assert.equal(seen.observation?.title, "signed in", `${what} ${JSON.stringify(seen)}`);
        else {
          assert.equal(seen.observation?.state, "available", JSON.stringify(seen));
          assert.equal((await call("browser.act", { sessionId, command: { commandId: 3, action: { kind: "navigate", url: `${base}/home` } } })).reason, "completed");
          assert.equal((await call("browser.observe", { sessionId })).observation?.title, "signed in", "its sign-in came back with it");
        }
      } finally { await host.close(); }
    }));
  } finally { PageExecutor.SIGN_IN_MS = bound; server.closeAllConnections(); server.close(); temp.remove(); }
});

/** An operator's browser with one tab, whose link can break. */
function operatorBrowser() {
  const state = { url: "about:blank", tabs: new Set([7]), attached: [], links: [], reachable: true, pressed: 0, hold: undefined };
  let next = 7;
  const connect = async request => {
    const tabId = request.tabId ?? next++; const link = new AbortController();
    state.tabs.add(tabId); state.attached.push(request.tabId === undefined ? "new" : tabId); state.links.push(link);
    if (request.tabId === undefined) state.url = "about:blank";
    return { rootTargetId: `tab_${tabId}`, epoch: `epoch${state.links.length}`, claimGeneration: 1, borrowedTab: true, signal: link.signal, drop: () => link.abort(new Error("connection_lost")), close: async () => {}, wire: { onEvent: () => () => {}, async send(method, params) {
      if (link.signal.aborted) throw new Error("connection_lost");
      if (method === "Target.attachToTarget") return { sessionId: `tab_${tabId}` };
      if (method === "Page.navigate") { state.url = params.url; return {}; }
      if (method === "Page.getFrameTree") return { frameTree: { frame: { id: "frame", loaderId: state.url, url: state.url } } };
      if (method === "Accessibility.getFullAXTree") { if (state.hold) { state.hold(); await new Promise((_, reject) => link.signal.addEventListener("abort", () => reject(new Error("connection_lost")), { once: true })); } return { nodes: [] }; }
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

test("a page that hangs past a command's own limit does not end the session", { timeout: 30_000 }, async () => {
  const { state, host, call } = operatorBrowser();
  try {
    const { sessionId } = await call("browser.session.start", { mode: "existing", target: { kind: "new_tab", instanceId: "i", url: "https://example.test/a" } });
    // Its input was sent and is never acknowledged.
    host.executors.get(sessionId).act = () => new Promise(() => {});
    const hung = call("browser.act", { sessionId, command: { commandId: 1, timeoutMs: 500, action: { kind: "scroll", x: 0, y: 10 } } });
    assert.ok(await until(() => state.links[0].signal.aborted), "its link is dropped");
    assert.equal((await hung).reason, "timed_out");
    const seen = await call("browser.observe", { sessionId });
    assert.equal(seen.observation?.state, "available", JSON.stringify(seen));
    assert.deepEqual(state.attached, ["new", 7], "its own tab, which stayed open");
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

// Dec 24: a read under way when the link broke answered a bare "cancelled", and the worker could not tell why.
test("a read whose link breaks under it is made again; after an action, it says what happened", { timeout: 30_000 }, async () => {
  const { state, host, call } = operatorBrowser();
  const breaks = () => { state.hold = undefined; state.links.at(-1).abort(new Error("connection_lost")); };
  try {
    const { sessionId } = await call("browser.session.start", { mode: "existing", target: { kind: "new_tab", instanceId: "i", url: "https://example.test/a" } });
    state.hold = breaks;
    assert.equal((await call("browser.observe", { sessionId })).observation.state, "available");
    assert.equal(state.links.length, 2);
    state.hold = breaks;
    const acted = await call("browser.act", { sessionId, command: { commandId: 1, action: { kind: "wait_for", ms: 1 }, observe: "local" } });
    assert.equal(acted.reason, "completed");
    assert.equal(acted.observation.errorCode, "connection_lost"); assert.match(acted.observation.detail, /observe/u);
    assert.equal((await call("browser.observe", { sessionId })).observation.state, "available");
  } finally { await host.close(); }
});

test("a call refused before it reached a page says what to do", async () => {
  const { host, call } = operatorBrowser();
  try {
    for (const [name, args, code] of [["browser.screenshot", { sessionId: "gone" }, "session_closed"], ["browser.session.start", { mode: "existing", target: { kind: "window" } }, "unsupported_capability"]]) {
      const refused = await call(name, args); assert.equal(refused.errorCode, code); assert.ok(refused.detail?.length > 20, JSON.stringify(refused));
    }
    const { sessionId } = await call("browser.session.start", { mode: "existing", target: { kind: "new_tab", instanceId: "i", url: "https://example.test/a" } });
    assert.match((await call("browser.observe", { sessionId, pageId: "tab_99" })).detail, /pages\.list/u);
  } finally { await host.close(); }
});

test("a person's browser that is not there is told apart from one that is busy, with the way on", async () => {
  const { state, host, call } = operatorBrowser();
  try {
    assert.equal((await call("browser.existing.discover", {})).detail, undefined);
    state.reachable = false;
    assert.match((await call("browser.existing.discover", {})).detail, /adapter status.*browser\.session\.start/u);
  } finally { await host.close(); }
});
