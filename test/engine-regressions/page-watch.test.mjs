import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import test from "node:test";

import { temporaryRoot } from "../../scripts/prototypes/support.mjs";
import { discoverBrowserExecutable } from "../../apps/mcp-server/src/browser-runtime/browser-discovery.ts";
import { createNewtonIdentity, openProfileStore } from "../../apps/mcp-server/src/browser-runtime/profile-store.ts";
import { EngineHost, ownedEngineConnection } from "../../apps/mcp-server/src/browser-runtime/engine-host.ts";
import { handleEngineMcp } from "../../apps/mcp-server/src/engine-mcp.ts";
import { PageExecutor } from "../../packages/driver/src/page-executor.ts";
import { SessionEngine } from "../../packages/driver/src/session-engine.ts";
import { lineChange, SessionWatches } from "../../packages/driver/src/session-watch.ts";

// Dec 2: an agent waiting on a platform's live support chat slept 90 to 240 s and took a screenshot, slow and able to
// miss a reply. browser.watch reports the chat's change as it lands. The fixture is that chat: messages in an open
// shadow root, a status line in a closed one, a cross-site frame inside it, and a clock outside it that never stops.
const CHAT = port => `<!doctype html><meta charset="utf-8"><title>Support</title>
<p id="clock">0</p>
<section id="chat" aria-label="Chat"><div id="log"></div><div id="status"></div>
<iframe title="Attachments" style="width:300px;height:60px;border:0" src="http://localhost:${port}/frame"></iframe></section>
<button onclick="ask()">Ask</button><button onclick="later()">Later</button><button onclick="noise()">Noise</button>
<button onclick="say('Reply: done')">Reply</button><button onclick="connect()">Connect</button><button onclick="statusLine('Advisor joined')">Status</button>
<button onclick="frames[0].postMessage('Invoice.pdf attached','*')">Attach</button><a href="/left">Leave</a>
<script>
setInterval(() => { clock.textContent = String(Date.now()); }, 150);
const log = document.getElementById('log').attachShadow({ mode: 'open' });
log.innerHTML = '<p>Waiting for an advisor</p><p>Hello, how can we help?</p>';
const closed = document.getElementById('status').attachShadow({ mode: 'closed' });
closed.innerHTML = '<span>Status: queued</span>';
function say(text) { const line = document.createElement('p'); line.textContent = text; log.append(line); return line; }
function statusLine(text) { closed.querySelector('span').textContent = 'Status: ' + text; }
function ask() {
  say('You: can you check the app review?');
  // The advisor's reply arrives in two parts, as a streamed chat message does.
  setTimeout(() => { const line = say('Advisor: part one'); setTimeout(() => { line.textContent = 'Advisor: part one, part two'; }, 300); }, 400);
}
function later() { setTimeout(() => say('Advisor: a later answer'), 200); }
function noise() { say('Note: still looking'); }
function connect() { log.querySelector('p').remove(); }
</script>`;
const FRAME = `<!doctype html><meta charset="utf-8"><p id="files">No files</p>
<script>addEventListener('message', event => { document.getElementById('files').textContent = event.data; });</script>`;

async function withHost(run) {
  const browser = discoverBrowserExecutable({ family: "chrome", env: process.env });
  if (!browser) { test.skip("Chrome is unavailable"); return; }
  const root = temporaryRoot("page-watch");
  const store = openProfileStore(`${root.root}/identities`);
  const fixture = http.createServer((request, response) => {
    response.setHeader("content-type", "text/html; charset=utf-8");
    const path = new URL(request.url, "http://fixture").pathname;
    response.end(path === "/frame" ? FRAME : path === "/left" ? "<!doctype html><p>Chat closed</p>" : CHAT(fixture.address().port));
  });
  await new Promise(resolve => fixture.listen(0, "::", resolve));
  const host = new EngineHost((_source, display) => ownedEngineConnection({ executablePath: browser.path, browserFamily: "chrome", profileStore: store,
    identityId: createNewtonIdentity(store, { browserFamily: "chrome" }).id, ephemeralIdentity: true, ...(display ? { display } : {}) }));
  host.watchDirectory = `${root.root}/watches`;
  let id = 0;
  const raw = async (name, args) => {
    const reply = await handleEngineMcp(host, { jsonrpc: "2.0", id: ++id, method: "tools/call", params: { name, arguments: args } }, { signal: new AbortController().signal });
    return { value: JSON.parse(reply.result.content.at(-1).text), isError: reply.result.isError === true };
  };
  const call = async (name, args) => { const { value, isError } = await raw(name, args); assert.ok(!isError, JSON.stringify(value)); return value; };
  try {
    const origin = `http://127.0.0.1:${fixture.address().port}/`;
    const { sessionId } = await call("browser.session.start", { url: origin });
    let commandId = 0;
    const click = name => call("browser.act", { sessionId, command: { commandId: ++commandId, action: { kind: "click", target: { kind: "semantic", role: name === "Leave" ? "link" : "button", name, exact: true } }, observe: "none" } });
    for (const deadline = Date.now() + 5000; Date.now() < deadline;) {
      if ((await call("browser.document.read", { sessionId, scope: { kind: "selector", selector: "#chat" } })).observation.text.includes("No files")) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    await run({ call, raw, click, sessionId, host, origin });
  } finally {
    await host.close().catch(() => undefined);
    fixture.close();
    root.remove();
  }
}

const chat = { kind: "selector", selector: "#chat" };

test("a watch reports a chat's reply whole, from shadow roots and a cross-site frame, and nothing for changes outside it", async () => {
  await withHost(async ({ call, click, sessionId }) => {
    const { watch: started } = await call("browser.watch", { sessionId, action: "start", scope: chat });
    assert.match(started.watchId, /^w\d+$/u);
    assert.equal(started.trust, "untrusted_page_content");
    assert.match(started.tail, /Hello, how can we help\?/u);
    assert.match(started.tail, /Status: queued/u, "the closed shadow root is read");
    assert.match(started.tail, /No files/u, "the cross-site frame inside the scope is read");

    // The clock outside the scope changes all the time; the watch stays quiet.
    const quiet = await call("browser.watch", { sessionId, action: "wait", watchId: started.watchId, timeoutMs: 2500 });
    assert.equal(quiet.watch.state, "unchanged");

    await click("Ask");
    const asked = Date.now();
    const { watch: reply } = await call("browser.watch", { sessionId, action: "wait", watchId: started.watchId, timeoutMs: 20000 });
    assert.equal(reply.state, "changed", JSON.stringify(reply));
    assert.equal(reply.trust, "untrusted_page_content");
    assert.deepEqual(reply.removed, []);
    // The reply's two parts come as one line, once it stopped changing.
    assert.deepEqual(reply.added.slice(-2), ["You: can you check the app review?", "Advisor: part one, part two"], JSON.stringify(reply));
    assert.ok(Date.now() - asked < 8000, `reported ${Date.now() - asked} ms after the question`);

    // A closed shadow root and the cross-site frame change too: no event reaches a page observer from either.
    await click("Status");
    const status = await call("browser.watch", { sessionId, action: "wait", watchId: started.watchId, timeoutMs: 20000 });
    assert.deepEqual([status.watch.state, status.watch.added, status.watch.removed], ["changed", ["Status: Advisor joined"], ["Status: queued"]]);
    await click("Attach");
    const attached = await call("browser.watch", { sessionId, action: "wait", watchId: started.watchId, timeoutMs: 20000 });
    assert.deepEqual([attached.watch.state, attached.watch.added], ["changed", ["Invoice.pdf attached"]]);
  });
});

test("a change made while nobody waits is reported by the next wait, and the session's lane stays free during a wait", async () => {
  await withHost(async ({ call, click, sessionId }) => {
    const { watch: started } = await call("browser.watch", { sessionId, action: "start", scope: chat });
    await click("Later");
    await new Promise(resolve => setTimeout(resolve, 1500));
    const before = Date.now();
    const { watch: missed } = await call("browser.watch", { sessionId, action: "wait", watchId: started.watchId, timeoutMs: 20000 });
    assert.deepEqual([missed.state, missed.added], ["changed", ["Advisor: a later answer"]]);
    assert.ok(Date.now() - before < 4000, "reported at once, not at the next change");

    // Reads and actions run while a wait is pending.
    const pending = call("browser.watch", { sessionId, action: "wait", watchId: started.watchId, timeoutMs: 30000 });
    const observedAt = Date.now();
    await call("browser.observe", { sessionId, query: { role: "button" } });
    assert.ok(Date.now() - observedAt < 5000, "observe was not held behind the wait");
    await click("Noise");
    const { watch: noise } = await pending;
    assert.deepEqual([noise.state, noise.added], ["changed", ["Note: still looking"]]);
  });
});

test("until narrows what counts, a navigation ends the watch, and stop and unknown watches answer plainly", async () => {
  await withHost(async ({ call, raw, click, sessionId }) => {
    const { watch: replies } = await call("browser.watch", { sessionId, action: "start", scope: chat, until: { text: "Reply:" } });
    const { watch: joined } = await call("browser.watch", { sessionId, action: "start", scope: chat, until: { gone: "Waiting for an advisor" } });
    await click("Noise");
    assert.equal((await call("browser.watch", { sessionId, action: "wait", watchId: replies.watchId, timeoutMs: 2500 })).watch.state, "unchanged");
    await click("Reply");
    const { watch: replied } = await call("browser.watch", { sessionId, action: "wait", watchId: replies.watchId, timeoutMs: 20000 });
    // Everything since the last report, the note before the reply included.
    assert.deepEqual([replied.state, replied.added], ["changed", ["Note: still looking", "Reply: done"]]);
    assert.equal((await call("browser.watch", { sessionId, action: "wait", watchId: joined.watchId, timeoutMs: 2000 })).watch.state, "unchanged");
    await click("Connect");
    const { watch: gone } = await call("browser.watch", { sessionId, action: "wait", watchId: joined.watchId, timeoutMs: 20000 });
    assert.deepEqual([gone.state, gone.removed], ["changed", ["Waiting for an advisor"]]);

    assert.deepEqual((await call("browser.watch", { sessionId, action: "stop", watchId: joined.watchId })).watch, { watchId: joined.watchId, state: "ended", reason: "stopped" });
    assert.equal((await call("browser.watch", { sessionId, action: "wait", watchId: joined.watchId })).watch.reason, "stopped");
    const unknown = await raw("browser.watch", { sessionId, action: "wait", watchId: "w99" });
    assert.deepEqual([unknown.isError, unknown.value.errorCode], [true, "unknown_watch"]);
    const missing = await raw("browser.watch", { sessionId, action: "start", scope: { kind: "selector", selector: "#nothing-here" } });
    assert.deepEqual([missing.isError, missing.value.errorCode], [true, "not_found"]);

    const waiting = call("browser.watch", { sessionId, action: "wait", watchId: replies.watchId, timeoutMs: 30000 });
    await click("Leave");
    const { watch: ended } = await waiting;
    assert.deepEqual([ended.state, ended.reason], ["ended", "navigated"]);
  });
});

test("notify file follows a watch into JSON lines a harness can tail, and only a host that keeps such files offers it", async () => {
  await withHost(async ({ call, raw, click, sessionId, host, origin }) => {
    const { watch: started, notifyFile } = await call("browser.watch", { sessionId, action: "start", scope: chat, notify: "file" });
    assert.equal((fs.statSync(notifyFile).mode & 0o777), 0o600);
    await click("Noise");
    let lines = [];
    for (const deadline = Date.now() + 15000; Date.now() < deadline && !lines.length;) {
      lines = fs.readFileSync(notifyFile, "utf8").split("\n").filter(Boolean).map(line => JSON.parse(line));
      if (!lines.length) await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.equal(lines.length, 1);
    assert.deepEqual([lines[0].watchId, lines[0].state, lines[0].added, lines[0].trust, lines[0].sessionId], [started.watchId, "changed", ["Note: still looking"], "untrusted_page_content", sessionId]);
    await call("browser.session.stop", { sessionId });
    for (const deadline = Date.now() + 5000; Date.now() < deadline && lines.length < 2;) {
      lines = fs.readFileSync(notifyFile, "utf8").split("\n").filter(Boolean).map(line => JSON.parse(line));
      if (lines.length < 2) await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.deepEqual([lines[1].state, lines[1].reason], ["ended", "session_stopped"]);

    // An embedding host (Newton Work) sets no directory: its model cannot read the host's files.
    host.watchDirectory = undefined;
    const { sessionId: other } = await call("browser.session.start", { url: origin });
    const refused = await raw("browser.watch", { sessionId: other, action: "start", notify: "file" });
    assert.deepEqual([refused.isError, refused.value.errorCode], [true, "unsupported_capability"]);
  });
});

test("a watch on a tab in the background of a person's browser still reports its change", async () => {
  const browser = discoverBrowserExecutable({ family: "chrome", env: process.env });
  if (!browser) { test.skip("Chrome is unavailable"); return; }
  const root = temporaryRoot("page-watch-hidden");
  const store = openProfileStore(`${root.root}/identities`);
  const identity = createNewtonIdentity(store, { browserFamily: "chrome" });
  const fixture = http.createServer((_request, response) => {
    response.setHeader("content-type", "text/html; charset=utf-8");
    response.end(`<!doctype html><div id="chat"><p>Waiting</p></div><button onclick="setTimeout(()=>{const p=document.createElement('p');p.textContent='Advisor: here now';chat.append(p)},1500)">Ask</button>`);
  });
  await new Promise(resolve => fixture.listen(0, "127.0.0.1", resolve));
  const owned = await ownedEngineConnection({ executablePath: browser.path, browserFamily: "chrome", profileStore: store, identityId: identity.id, ephemeralIdentity: true });
  // As in hidden-borrowed-tab: a second tab hides the page, the connection is the person's browser's, and its add-on
  // cannot keep the tab rendering, so the page runs as a background tab does.
  const wire = { send: (method, params, route) => method === "Emulation.setFocusEmulationEnabled" ? Promise.reject(new Error("unsupported_method")) : owned.wire.send(method, params, route), onEvent: listener => owned.wire.onEvent(listener) };
  const executor = new PageExecutor({ ...owned, wire, ownsBrowser: false, borrowedTab: true });
  try {
    await executor.start(`http://127.0.0.1:${fixture.address().port}/`, { timeoutMs: 15_000 });
    const engine = new SessionEngine("page-watch-hidden", executor);
    const started = await engine.watches.start({ scope: { kind: "selector", selector: "#chat" } });
    await engine.submit({ commandId: 1, action: { kind: "click", target: { kind: "semantic", role: "button", name: "Ask", exact: true } }, timeoutMs: 5000, observe: "none" });
    await owned.wire.send("Target.createTarget", { url: "about:blank" });
    const page = executor.bindPage(), binding = executor.directory.binding(page, 1);
    const hidden = (await executor.send(binding, "Runtime.evaluate", { expression: "document.visibilityState", returnByValue: true })).result.value;
    assert.equal(hidden, "hidden", "the watched tab is in the background");
    const result = await engine.watches.wait(started.watchId, 20_000);
    assert.deepEqual([result.state, result.added], ["changed", ["Advisor: here now"]]);
    await engine.stop();
  } finally {
    await executor.close().catch(() => undefined);
    await owned.close?.().catch(() => undefined);
    fixture.close();
    root.remove();
  }
});

test("line changes keep page order and bound what they return", () => {
  assert.deepEqual(lineChange("a\nb\nc", "a\nb\nc\nd\ne"), { added: ["d", "e"], removed: [], addedLines: 2, removedLines: 0 });
  assert.deepEqual(lineChange("a\nb\nc", "a\nx\nc"), { added: ["x"], removed: ["b"], addedLines: 1, removedLines: 1 });
  assert.deepEqual(lineChange("a\n\n  b  ", "a\nb"), { added: [], removed: [], addedLines: 0, removedLines: 0 }, "blank lines and spacing are not changes");
  const long = Array.from({ length: 400 }, (_, index) => `line ${index} ${"x".repeat(40)}`).join("\n");
  const grown = lineChange("", long);
  assert.equal(grown.addedLines, 400);
  assert.equal(grown.truncated, true);
  assert.equal(grown.added.at(-1), `line 399 ${"x".repeat(40)}`, "the newest lines are kept");
  assert.ok(grown.added.join("").length <= 6000);
});

test("a watch's first read that comes back stale while the page re-renders is read again", async () => {
  // Dec 3, live in a Work task: start on a clock the page redraws every second answered stale_target once.
  const page = { pageId: "p1", frameId: "p1", documentGeneration: 2 };
  const answers = [{ state: "unavailable", errorCode: "stale_target" }, { state: "available", trust: "untrusted_page_content", scope: "document", page, nodes: [], text: "01:04:31", complete: true }];
  let reads = 0;
  const watches = new SessionWatches({ read: async () => answers[Math.min(reads++, 1)], bindPage: () => page },
    { now: () => performance.now(), schedule: (callback, ms) => { const timer = setTimeout(callback, ms); return () => clearTimeout(timer); } });
  const started = await watches.start({ scope: { kind: "selector", selector: "#clock" } });
  assert.deepEqual([started.tail, reads], ["01:04:31", 2]);
  const missing = new SessionWatches({ read: async () => ({ state: "unavailable", errorCode: "not_found" }), bindPage: () => page },
    { now: () => 0, schedule: callback => { callback(); return () => undefined; } });
  await assert.rejects(missing.start({ scope: { kind: "selector", selector: "#nothing" } }), /not_found/u, "a scope that is not there is refused at once");
});
