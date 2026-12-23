import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";

import { temporaryRoot } from "../../scripts/prototypes/support.mjs";
import { discoverBrowserExecutable } from "../../apps/mcp-server/src/browser-runtime/browser-discovery.ts";
import { createNewtonIdentity, openProfileStore } from "../../apps/mcp-server/src/browser-runtime/profile-store.ts";
import { ownedEngineConnection } from "../../apps/mcp-server/src/browser-runtime/engine-host.ts";
import { normalizeToolArguments } from "../../apps/mcp-server/src/argument-normalization.ts";
import { PageExecutor } from "../../packages/driver/src/page-executor.ts";
import { SessionEngine } from "../../packages/driver/src/session-engine.ts";

// Waits read the whole page four times a second and, for something that never came, until their limit: 190 of 638 minutes
// of actions in one month of real sessions. Each fixture is one way a page brings its content, or does not.
const PAGES = {
  "/still": `<title>Orders</title><h1>Orders</h1><p>Winter launch FR v1</p><p>You have no access to billing</p>`,
  "/late": `<title>Late</title><div id="a"></div><script>window.show=()=>{const p=document.createElement('p');p.textContent='Ready now';document.querySelector('#a').append(p)}</script>`,
  "/closed": `<title>Closed</title><x-box></x-box><script>customElements.define('x-box',class extends HTMLElement{constructor(){super();const r=this.attachShadow({mode:'closed'});setTimeout(()=>r.innerHTML='<p>Inside now</p>',700)}})</script>`,
  "/open": `<title>Open</title><x-box></x-box><script>customElements.define('x-box',class extends HTMLElement{constructor(){super();const r=this.attachShadow({mode:'open'});r.innerHTML='<p>Old</p>';window.show=()=>{r.querySelector('p').textContent='Inside open'}}})</script>`,
  "/slow": `<title>Slow</title><p>Loading the report</p><script>setTimeout(()=>fetch('/hold').then(r=>r.text()).then(t=>document.body.append(t)),300)</script>`,
  "/spinner": `<title>Busy</title><style>@keyframes s{to{transform:rotate(1turn)}}i{display:block;width:20px;height:20px;animation:s 1s linear infinite}</style><i></i><script>setTimeout(()=>document.body.append('Import done'),7000)</script>`,
  "/dot": `<title>Dot</title><style>@keyframes p{50%{opacity:.4}}i{display:block;width:12px;height:12px;background:#36c;animation:p 2s linear infinite}</style><i></i><p>All here</p><script>document.getAnimations()[0].currentTime=20000</script>`,
  "/busy": `<title>Busy</title><div aria-busy="true" style="height:20px">Working</div><script>setTimeout(()=>document.body.append('Import done'),7000)</script>`,
  "/parts": `<title>Parts</title><ul></ul><script>let n=0;const t=setInterval(()=>{const li=document.createElement('li');li.textContent='Part '+ ++n;document.querySelector('ul').append(li);if(n===6)clearInterval(t)},200)</script>`,
  "/answered": `<title>Answered</title><p>All here</p><script>fetch('/stream')</script>`,
  "/ticker": `<title>Ticker</title><b></b><script>setInterval(()=>document.querySelector('b').textContent=String(Math.random()),40)</script>`,
};

async function withPage(run) {
  const browser = discoverBrowserExecutable({ family: "chrome", env: process.env });
  if (!browser) { test.skip("Chrome is unavailable"); return; }
  const root = temporaryRoot("page-waits");
  const store = openProfileStore(`${root.root}/identities`);
  const identity = createNewtonIdentity(store, { browserFamily: "chrome" });
  const fixture = http.createServer((request, response) => {
    response.setHeader("content-type", "text/html; charset=utf-8");
    if (request.url === "/hold") { setTimeout(() => response.end("Report total 42"), 7_000); return; }
    if (request.url === "/stream") { response.write("ok"); return; }
    response.end(`<!doctype html>${PAGES[request.url] ?? ""}`);
  });
  await new Promise(resolve => fixture.listen(0, "127.0.0.1", resolve));
  const executor = new PageExecutor(await ownedEngineConnection({ executablePath: browser.path, browserFamily: "chrome", profileStore: store, identityId: identity.id, ephemeralIdentity: true }));
  const origin = `http://127.0.0.1:${fixture.address().port}`;
  try {
    await executor.start(`${origin}/still`, { timeoutMs: 15_000 });
    const engine = new SessionEngine("page-waits", executor);
    const act = async action => {
      const from = performance.now();
      const receipt = await engine.submit({ commandId: engine.nextCommandId, action, timeoutMs: 40_000, maxBytes: 8192, observe: "none" });
      return { receipt, ms: performance.now() - from, step: receipt.steps[0] };
    };
    const open = async path => assert.equal((await act({ kind: "navigate", url: origin + path })).receipt.reason, "completed");
    const evaluate = expression => executor.send(executor.directory.binding(executor.bindPage(), 1), "Runtime.evaluate", { expression, returnByValue: true });
    await run({ act, open, evaluate, executor });
  } finally {
    await executor.close().catch(() => undefined);
    fixture.close(); fixture.closeAllConnections(); root.remove();
  }
}

test("a wait ends once the page stands still, saying what it shows, and keepWaiting waits on", { timeout: 60_000 }, () => withPage(async ({ act, open, executor }) => {
  let reads = 0;
  const send = executor.send.bind(executor);
  executor.send = (binding, method, params) => { if (method === "DOM.resolveNode") reads++; return send(binding, method, params); };
  const gone = await act({ kind: "wait_for", text: "Winter launch FR v2", timeoutMs: 25_000 });
  assert.equal(gone.receipt.errorCode, "timed_out", JSON.stringify(gone.receipt));
  assert.ok(gone.ms < 15_000, `ended after ${gone.ms} ms`);
  assert.match(gone.step.detail, /stood still.*keepWaiting/su);
  assert.deepEqual(gone.step.seen.nearest, ["Winter launch FR v1"]);
  assert.equal(gone.step.seen.title, "Orders");
  assert.match(gone.step.seen.text, /no access to billing/u);
  assert.ok(reads < 30, `${reads} page reads on a page that did not change`);
  const kept = await act({ kind: "wait_for", text: "Winter launch FR v2", timeoutMs: 7_000, keepWaiting: true });
  assert.equal(kept.receipt.errorCode, "timed_out");
  assert.ok(kept.ms >= 6_900, `kept waiting ${kept.ms} ms`);
  await open("/late");
}));

test("a wait sees a change when it happens, wherever the page makes it", { timeout: 60_000 }, () => withPage(async ({ act, open, evaluate }) => {
  for (const [path, text] of [["/late", "Ready now"], ["/open", "Inside open"]]) {
    await open(path);
    const waiting = act({ kind: "wait_for", text, timeoutMs: 20_000 });
    await new Promise(resolve => setTimeout(resolve, 1_500));
    const from = performance.now();
    await evaluate("show()");
    const met = await waiting;
    assert.equal(met.receipt.reason, "completed", `${path}: ${JSON.stringify(met.receipt)}`);
    assert.ok(performance.now() - from < 1_000, `${path}: seen ${performance.now() - from} ms after it showed`);
  }
  await open("/closed");
  assert.equal((await act({ kind: "wait_for", text: "Inside now", timeoutMs: 20_000 })).receipt.reason, "completed", "a closed shadow root announces nothing, and is still seen");
}));

test("a page at work is not standing still", { timeout: 90_000, concurrency: 3 }, async t => {
  // A dot that has pulsed since long before is decoration.
  await t.test("/dot", () => withPage(async ({ act, open }) => {
    await open("/dot");
    const { step, ms } = await act({ kind: "wait_for", text: "Import done", timeoutMs: 30_000 });
    assert.match(step.detail, /stood still/u, JSON.stringify(step));
    assert.ok(ms < 20_000, `ended after ${ms} ms`);
  }));
  await Promise.all([["/slow", "Report total 42"], ["/spinner", "Import done"], ["/busy", "Import done"]].map(([path, text]) => t.test(path, () => withPage(async ({ act, open }) => {
    await open(path);
    const met = await act({ kind: "wait_for", text, timeoutMs: 30_000 });
    assert.equal(met.receipt.reason, "completed", JSON.stringify(met.receipt));
  }))));
});

test("settled waits for the page itself", { timeout: 60_000 }, () => withPage(async ({ act, open, evaluate }) => {
  await open("/parts");
  const settled = await act({ kind: "wait_for", state: "settled" });
  assert.equal(settled.step.postcondition.condition, "settled", JSON.stringify(settled.receipt));
  assert.equal((await evaluate("document.querySelectorAll('li').length")).result.value, 6);
  // Dec 22: an admin's analytics call was answered and never read, so Chromium never called it finished: every wait ran out.
  await open("/answered");
  const answered = await act({ kind: "wait_for", state: "settled" });
  assert.equal(answered.step.postcondition.condition, "settled");
  assert.ok(answered.ms < 6_000, `settled after ${answered.ms} ms`);
  const gone = await act({ kind: "wait_for", text: "Not on this page", timeoutMs: 14_000 });
  assert.match(gone.step.detail, /stood still/u, JSON.stringify(gone.step));
  await open("/ticker");
  const never = await act({ kind: "wait_for", state: "settled", timeoutMs: 1_500 });
  assert.equal(never.receipt.reason, "completed");
  assert.equal(never.step.postcondition.condition, "still_changing");
  for (const written of [{ kind: "wait_for", state: "networkidle" }, { kind: "wait_for_load_state" }, { kind: "waitForNetworkIdle" }]) {
    const { args } = normalizeToolArguments("browser.act", { sessionId: "s", command: { commandId: 1, action: written } });
    assert.deepEqual(args.command.action, { kind: "wait_for", state: "settled" }, JSON.stringify(written));
  }
}));
