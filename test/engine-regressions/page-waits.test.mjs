import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";

import { temporaryRoot } from "../../scripts/prototypes/support.mjs";
import { discoverBrowserExecutable } from "../../apps/mcp-server/src/browser-runtime/browser-discovery.ts";
import { createNewtonIdentity, openProfileStore } from "../../apps/mcp-server/src/browser-runtime/profile-store.ts";
import { ownedEngineConnection } from "../../apps/mcp-server/src/browser-runtime/engine-host.ts";
import { normalizeToolArguments } from "../../apps/mcp-server/src/argument-normalization.ts";
import { PageExecutor } from "../../packages/driver/src/page-executor.ts";
import { compactResult } from "../../packages/core/src/receipt-encoding.ts";
import { CommandContext } from "../../packages/driver/src/command-context.ts";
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
  "/ads": `<title>Ads</title><p>All here</p>${'<iframe width="1" height="1" srcdoc="helper"></iframe>'.repeat(40)}<iframe srcdoc="An ad"></iframe>`,
  "/steps": `<title>Steps</title><p>Step 1</p><script>let n=1;setInterval(()=>{document.querySelector('p').textContent='Step '+ ++n},2500)</script>`,
  "/turning": `<title>Turning</title><style>@keyframes s{to{transform:rotate(1turn)}}i{display:block;width:20px;height:20px;animation:s 1s linear infinite}</style><i></i><script>document.getAnimations()[0].currentTime=13500</script>`,
  "/busy": `<title>Busy</title><div aria-busy="true" style="height:20px">Working</div><script>setTimeout(()=>document.body.append('Import done'),7000)</script>`,
  "/parts": `<title>Parts</title><ul></ul><script>let n=0;const t=setInterval(()=>{const li=document.createElement('li');li.textContent='Part '+ ++n;document.querySelector('ul').append(li);if(n===6)clearInterval(t)},200)</script>`,
  "/answered": `<title>Answered</title><p>All here</p><script>fetch('/stream')</script>`,
  // As a shop's tracking does: scripts of its own workers, whose end the browser tells to the workers only.
  "/workers": `<title>Workers</title><p>All here</p><script>for(let n=0;n<3;n++)new Worker('/worker.js?'+n)</script>`,
  // Every widget keeps its content in a closed root, where only the browser itself can look.
  "/widgets": `<title>Widgets</title><h1>Widgets</h1><script>customElements.define('x-one',class extends HTMLElement{constructor(){super();this.attachShadow({mode:'closed'}).innerHTML='<p>Widget</p>'}});for(let n=0;n<400;n++)document.body.append(document.createElement('x-one'))</script><p>The last line</p>`,
  "/replaced": `<title>Replaced</title><button>Insert</button><div></div><script>setInterval(()=>{document.querySelector('div').innerHTML='<iframe srcdoc="<p>helper</p>"></iframe>'},15)</script>`,
  "/ticker": `<title>Ticker</title><b></b><script>setInterval(()=>document.querySelector('b').textContent=String(Math.random()),40)</script>`,
};

/** Runs each case in a tab and session of its own, side by side in one browser. */
async function withPage(...cases) {
  const browser = discoverBrowserExecutable({ family: "chrome", env: process.env });
  if (!browser) { test.skip("Chrome is unavailable"); return; }
  const root = temporaryRoot("page-waits");
  const store = openProfileStore(`${root.root}/identities`);
  const identity = createNewtonIdentity(store, { browserFamily: "chrome" });
  const fixture = http.createServer((request, response) => {
    response.setHeader("content-type", "text/html; charset=utf-8");
    if (request.url === "/hold") { setTimeout(() => response.end("Report total 42"), 7_000); return; }
    if (request.url.startsWith("/worker.js")) { response.setHeader("content-type", "text/javascript"); response.end("setInterval(()=>{},1000)"); return; }
    if (request.url === "/stream") { response.write("ok"); return; }
    response.end(`<!doctype html>${PAGES[request.url] ?? ""}`);
  });
  await new Promise(resolve => fixture.listen(0, "127.0.0.1", resolve));
  const owned = await ownedEngineConnection({ executablePath: browser.path, browserFamily: "chrome", profileStore: store, identityId: identity.id, ephemeralIdentity: true });
  const origin = `http://127.0.0.1:${fixture.address().port}`;
  const session = async (run, connection) => {
    const executor = new PageExecutor(connection);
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
    } finally { await executor.close().catch(() => undefined); }
  };
  try {
    if (cases.length === 1) await session(cases[0], owned);
    else {
      const ended = await Promise.allSettled(cases.map(async run => session(run, { ...owned, ownsBrowser: false, borrowedTab: true, close: async () => {}, rootTargetId: (await owned.wire.send("Target.createTarget", { url: "about:blank" })).targetId })));
      const failed = ended.filter(({ status }) => status === "rejected").map(({ reason }) => reason);
      if (failed.length) throw failed.length === 1 ? failed[0] : new AggregateError(failed, failed.map(({ message }) => message).join("\n"));
    }
  } finally {
    await owned.close().catch(() => undefined);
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

// Pauses of a set length were 17,441 of the 23,600 seconds actions took in one day, most of them on a page long done.
/** A wait of the given length that nothing may shorten. */
const whole = (path, action) => async ({ act, open }) => {
  await open(path);
  const wait = await act(action);
  assert.ok(wait.ms >= action.ms - 50, `${path} waited ${wait.ms} of ${action.ms} ms`);
  assert.equal(wait.step.endedEarly, undefined, path);
};
test("a long pause ends once the page stands still and says so, and goes on while the page works", { timeout: 90_000 }, () => withPage(async ({ act, evaluate }) => {
  const early = await act({ kind: "wait_for", ms: 20_000 });
  assert.equal(early.receipt.reason, "completed", JSON.stringify(early.receipt));
  assert.ok(early.ms >= 4_900 && early.ms < 15_000, `ended after ${early.ms} ms`);
  assert.match(early.step.endedEarly, /^Waited [\d.]+ of 20 s: .*stood still.*keepWaiting: true/su);
  assert.match(JSON.stringify(compactResult(early.receipt)), /endedEarly/u, "the short answer keeps it");
  // The page stood still before the next waits began, which says nothing about what was just set off.
  const next = await act({ kind: "wait_for", ms: 5_500 });
  assert.ok(next.ms >= 4_900, `ended after ${next.ms} ms`);
  await evaluate("void setTimeout(()=>document.body.append('Saved it'),1500)");
  assert.equal((await act({ kind: "wait_for", text: "Saved it" })).receipt.reason, "completed");
}, whole("/still", { kind: "wait_for", ms: 6_000, keepWaiting: true }), whole("/steps", { kind: "wait_for", ms: 8_000 }),
whole("/turning", { kind: "wait_for", ms: 8_000 }), whole("/slow", { kind: "wait_for", ms: 6_500 })));

test("a pause before another step is whole: nobody saw that what the step needs was still due", async () => {
  const seen = [];
  const page = { pageId: "p", frameId: "p", documentGeneration: 1 };
  const engine = new SessionEngine("pauses", { bindPage: () => page, act: async (_context, _page, action) => { seen.push(action.waitFor?.keepWaiting === true); return { state: "met", kind: "condition" }; }, observe: async () => ({ state: "none" }), close: async () => {} });
  const wait = { kind: "wait_for", ms: 9_000 }, save = { kind: "click", target: { kind: "ref", ref: "e1" } }, go = { kind: "navigate", url: "https://example.com/" };
  const kept = async steps => { seen.length = 0; const { reason } = await engine.submit({ commandId: engine.nextCommandId, action: steps.length > 1 ? { kind: "sequence", steps } : steps[0], observe: "none" }); assert.equal(reason, "completed"); return seen.slice(); };
  assert.deepEqual(await kept([save, wait]), [false, false]);
  assert.deepEqual(await kept([wait, save]), [true, false], "the control it names may be due later");
  assert.deepEqual(await kept([wait, { kind: "wait_for", text: "Saved" }]), [true, false]);
  assert.deepEqual(await kept([wait, wait]), [false, false], "nothing acts after them");
  for (const leaving of [go, { kind: "reload" }, { kind: "back" }, { kind: "forward" }]) assert.deepEqual(await kept([save, wait, leaving]), [false, true, false], leaving.kind);
  assert.deepEqual(await kept([wait, wait, go]), [true, true, false], "a pause after a pause is one longer pause");
  assert.deepEqual(await kept([{ ...save, waitFor: { ms: 9_000 } }, go]), [true, false], "a click's own pause too");
});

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

test("a page at work is not standing still", { timeout: 90_000 }, () => withPage(async ({ act, open }) => {
  // A dot that has pulsed since long before is decoration.
  await open("/dot");
  const { step, ms } = await act({ kind: "wait_for", text: "Import done", timeoutMs: 30_000 });
  assert.match(step.detail, /stood still/u, JSON.stringify(step));
  assert.ok(ms < 20_000, `ended after ${ms} ms`);
}, ...[["/slow", "Report total 42"], ["/spinner", "Import done"], ["/busy", "Import done"]].map(([path, text]) => async ({ act, open }) => {
  await open(path);
  const met = await act({ kind: "wait_for", text, timeoutMs: 30_000 });
  assert.equal(met.receipt.reason, "completed", `${path}: ${JSON.stringify(met.receipt)}`);
})));

// 97 of 121 settled waits in one day ran their whole eight seconds.
test("a page with dozens of helper frames is settled once it stands still, and a frame that shows still counts", { timeout: 60_000 }, () => withPage(async ({ act, open, evaluate }) => {
  await open("/ads");
  const { step } = await act({ kind: "wait_for", state: "settled" });
  assert.equal(step.postcondition.condition, "settled");
  // New content each time, not one element changed over and over.
  await evaluate("let last=[...document.querySelectorAll('iframe')].at(-1).contentDocument.body;const add=()=>{last=last.appendChild(document.createElement('i'))};add();void setInterval(add,200)");
  assert.equal((await act({ kind: "wait_for", state: "settled", timeoutMs: 3_000 })).step.postcondition.condition, "still_changing");
}));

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

// Six shops of an agency, Dec 2026: every wait for "settled" ran its whole 8 seconds, for the workers of the shop's tracking.
test("a page whose workers run on is settled", { timeout: 40_000 }, () => withPage(async ({ act, open }) => {
  await open("/workers");
  const settled = await act({ kind: "wait_for", state: "settled" });
  assert.equal(settled.step.postcondition.condition, "settled", JSON.stringify(settled.receipt));
  assert.ok(settled.ms < 4_000, `settled after ${settled.ms} ms`);
}));

// 18 of 96 page reads of a shop failed in three days: letting go of each element by itself filled the browser's queue.
test("a page of hundreds of closed widgets is read, and asked again at once", { timeout: 40_000 }, () => withPage(async ({ open, executor }) => {
  await open("/widgets");
  const context = () => new CommandContext(20_000);
  for (let read = 0; read < 3; read++) {
    const answer = await executor.readDocument(context(), executor.bindPage(), 8192);
    assert.match(JSON.stringify(answer), /Widgets/u);
  }
}));

// A document's insert dialog, Dec 29 2026: it was open, and the click that opened it failed after its whole wait.
test("a wait finds what is there beside a frame that is replaced over and over", { timeout: 40_000 }, () => withPage(async ({ act, open }) => {
  await open("/replaced");
  for (let round = 0; round < 5; round++) {
    const found = await act({ kind: "wait_for", target: { kind: "semantic", role: "button", name: "Insert" }, timeoutMs: 1_500 });
    assert.equal(found.receipt.reason, "completed", JSON.stringify(found.receipt));
    assert.ok(found.ms < 1_000, `found after ${found.ms} ms`);
  }
}));
