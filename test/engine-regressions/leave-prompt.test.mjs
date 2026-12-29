import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";

import { temporaryRoot } from "../../scripts/prototypes/support.mjs";
import { discoverBrowserExecutable } from "../../apps/mcp-server/src/browser-runtime/browser-discovery.ts";
import { createNewtonIdentity, openProfileStore } from "../../apps/mcp-server/src/browser-runtime/profile-store.ts";
import { ownedEngineConnection } from "../../apps/mcp-server/src/browser-runtime/engine-host.ts";
import { PageExecutor } from "../../packages/driver/src/page-executor.ts";
import { SessionEngine } from "../../packages/driver/src/session-engine.ts";

// A page that asks before it is left ("Leave site?") answers nothing until the question is answered. Reads said only that
// it was loading, for good; in the operator's own browser a navigation took its whole budget and then said completed.
test("a page that asks whether to leave says so, at once, in every read, and the answer goes on or stays", { timeout: 60_000 }, async t => {
  const browser = discoverBrowserExecutable({ family: "chrome", env: process.env });
  if (!browser) { t.skip("Chrome is unavailable"); return; }
  const root = temporaryRoot("leave-prompt");
  const server = http.createServer((request, response) => {
    response.setHeader("content-type", "text/html; charset=utf-8");
    response.end(request.url === "/next" ? "<title>Next</title><button>Fine</button>"
      : `<title>Form</title><input aria-label="Name"><script>addEventListener("beforeunload", event => { event.preventDefault(); event.returnValue = "x"; });</script>`);
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const store = openProfileStore(`${root.root}/identities`), url = `http://127.0.0.1:${server.address().port}`;
  const owned = await ownedEngineConnection({ executablePath: browser.path, browserFamily: "chrome", profileStore: store, identityId: createNewtonIdentity(store, { browserFamily: "chrome" }).id, ephemeralIdentity: true });
  const opened = [];
  t.after(async () => { for (const executor of opened) await executor.close().catch(() => undefined); await owned.close(); server.closeAllConnections(); server.close(); root.remove(); });
  // As in the operator's own browser too: a tab of theirs.
  for (const borrowed of [false, true]) {
    const executor = new PageExecutor(borrowed ? { ...owned, ownsBrowser: false, borrowedTab: true } : { ...owned, ownsBrowser: false });
    opened.push(executor);
    if (borrowed) await owned.wire.send("Target.createTarget", { url: "about:blank" });
    await executor.start(`${url}/`, { timeoutMs: 15_000 });
    const engine = new SessionEngine(`leave-${borrowed}`, executor);
    const act = (action, observe) => engine.submit({ commandId: engine.nextCommandId, action, timeoutMs: 8_000, maxBytes: 16_384, ...(observe ? { observe } : {}) });
    const leave = async observe => {
      await act({ kind: "type", target: { kind: "selector", selector: "input" }, value: "x" });
      return act({ kind: "navigate", url: `${url}/next` }, observe);
    };
    for (const observe of [undefined, "screenshot", "document"]) {
      const receipt = await leave(observe);
      assert.equal(receipt.observation.dialog?.type, "beforeunload", JSON.stringify([borrowed, observe, receipt]));
      for (const read of [{}, { mode: "document" }, { mode: "records", recordShape: "links" }, { mode: "focus" }, { mode: "geometry" }])
        assert.equal((await engine.observe({ maxBytes: 8192, ...read })).dialog?.type, "beforeunload", JSON.stringify([borrowed, read]));
      assert.equal((await engine.screenshot({ maxBytes: 65_536 })).dialog?.type, "beforeunload");
      const stayed = await act({ kind: "dialog_dismiss" });
      assert.equal(stayed.reason, "completed"); assert.equal(stayed.observation.title, "Form", JSON.stringify(stayed));
    }
    await leave();
    const gone = await act({ kind: "dialog_accept" });
    assert.equal(gone.observation.title, "Next", JSON.stringify(gone));
  }
});

// The operator, Dec 29 2026: "the page will just pop up into my face when a worker is just doing stuff". Chrome shows its own
// "Leave site?" in front of everything, so in the operator's own browser it must never come to that.
test("in the operator's own browser leaving a page with unsaved text asks without Chrome's dialog", { timeout: 60_000 }, async t => {
  const browser = discoverBrowserExecutable({ family: "chrome", env: process.env });
  if (!browser) { t.skip("Chrome is unavailable"); return; }
  const root = temporaryRoot("leave-quietly"), form = `<title>Form</title><input aria-label="Name"><script>`;
  const pages = { "/listener": `${form}addEventListener("beforeunload", event => { event.preventDefault(); });</script>`, "/handler": `${form}onbeforeunload = () => "x";</script>`,
    "/frame": `<title>Form</title><iframe src="/listener"></iframe><input aria-label="Name">`, "/calm": `${form}addEventListener("beforeunload", () => { sessionStorage.left = 1; });</script>` };
  const server = http.createServer((request, response) => { response.setHeader("content-type", "text/html; charset=utf-8"); response.end(pages[request.url] ?? "<title>Next</title><button>Fine</button>"); });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const store = openProfileStore(`${root.root}/identities`), url = `http://127.0.0.1:${server.address().port}`;
  const owned = await ownedEngineConnection({ executablePath: browser.path, browserFamily: "chrome", profileStore: store, identityId: createNewtonIdentity(store, { browserFamily: "chrome" }).id, ephemeralIdentity: true });
  let executor; const shown = [];
  t.after(async () => { await executor?.close().catch(() => undefined); await owned.close(); server.closeAllConnections(); server.close(); root.remove(); });
  owned.wire.onEvent(event => { if (event.method === "Page.javascriptDialogOpening") shown.push(event.params.type); });
  executor = new PageExecutor({ ...owned, ownsBrowser: false, borrowedTab: true });
  await executor.start(`${url}/calm`, { timeoutMs: 15_000 });
  const engine = new SessionEngine("leave-quietly", executor);
  const act = action => engine.submit({ commandId: engine.nextCommandId, action, timeoutMs: 8_000, maxBytes: 16_384 });
  const type = () => act({ kind: "type", target: { kind: "selector", selector: "input" }, value: "x" });
  await type();
  assert.equal((await act({ kind: "navigate", url: `${url}/listener` })).observation.title, "Form", "a page that does not mind is left");
  for (const [path, leave] of [["/listener", { kind: "navigate", url: `${url}/next` }], ["/handler", { kind: "reload" }], ["/listener", { kind: "back" }]]) {
    await act({ kind: "navigate", url: url + path }); await type();
    const asked = await act(leave);
    assert.equal(asked.observation.dialog?.type, "beforeunload", JSON.stringify([path, asked]));
    assert.equal((await act({ kind: "dialog_dismiss" })).observation.title, "Form");
    await act(leave);
    const left = await act({ kind: "dialog_accept" });
    assert.equal(left.reason, "completed", JSON.stringify(left)); assert.equal(left.observation.dialog, undefined);
    if (leave.url) assert.equal(left.observation.title, "Next");
  }
  assert.deepEqual(shown, [], "Chrome showed nothing");
});
