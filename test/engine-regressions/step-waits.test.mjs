import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";

import { temporaryRoot } from "../../scripts/prototypes/support.mjs";
import { discoverBrowserExecutable } from "../../apps/mcp-server/src/browser-runtime/browser-discovery.ts";
import { createNewtonIdentity, openProfileStore } from "../../apps/mcp-server/src/browser-runtime/profile-store.ts";
import { ownedEngineConnection } from "../../apps/mcp-server/src/browser-runtime/engine-host.ts";
import { PageExecutor } from "../../packages/driver/src/page-executor.ts";
import { SessionEngine } from "../../packages/driver/src/session-engine.ts";

// In one day of real calls 2,890 of 3,107 waits were guessed pauses, because a step failed at once on a control the page
// was about to show, and a picture came before what the step had set off.
const later = (ms, body) => `setTimeout(()=>{${body}},${ms});`;
const button = (name, more = "") => `document.body.append(Object.assign(document.createElement('button'),{textContent:'${name}',onclick(){window.pressed=(window.pressed||0)+1;${more}}}));`;
const PAGES = {
  "/late": `<p>Orders</p><script>${later(1200, button("Export"))}</script>`,
  "/fetched": `<p>Orders</p><script>fetch('/wait?1500').then(()=>{${button("Export")}})</script>`,
  "/covered": `<button onclick="window.pressed=(window.pressed||0)+1">Publish</button><div id=c style="position:fixed;inset:0;background:#fff">Saving</div><script>${later(1500, "c.remove()")}</script>`,
  "/disabled": `<button disabled onclick="window.pressed=(window.pressed||0)+1">Save</button><script>${later(1500, "document.querySelector('button').disabled=false")}</script>`,
  "/still": `<button>Save</button>`,
  "/wizard": `<h1>Step 1</h1><button>Next</button><script>let n=1;document.querySelector('button').onclick=async()=>{const from=n;window.asked=[...(window.asked||[]),from];await fetch('/wait?800');n=from+1;document.querySelector('h1').textContent='Step '+n}</script>`,
  "/results": `<button onclick="fetch('/wait?1500').then(()=>fetch('/wait?700')).then(()=>{document.body.style.background='rgb(255,0,0)'})">Show</button>`,
  "/analytics": `<button onclick="fetch(location.origin.replace('127.0.0.1','localhost')+'/wait?6000',{mode:'no-cors'})">Show</button>`,
  "/shell": `<iframe src="APP/app" width=600 height=300></iframe>`,
  "/app": `<p>Loading</p><script>fetch('/wait?1500').then(()=>{document.body.innerHTML='';${button("Create", "document.body.append('Made')")}})</script>`,
  "/leaves": `<button onclick="location.href='/after'">Open</button><button>Continue</button>`,
  "/after": `<title>After</title><script>${later(900, button("Continue"))}</script>`,
};

PAGES["/publish"] = `<button onclick="fetch('/wait?900').then(()=>{const b=document.createElement('b');b.textContent='Publishing';document.body.append(b);setTimeout(()=>b.textContent='Published',900)})">Publish</button>`;
PAGES["/sort"] = `<style>input{position:absolute;opacity:0;left:9px;top:9px;width:300px;height:90px}label{display:block;margin:12px}</style><form>${["Newest", "Price low", "Price high"].map(name => `<input type=radio name=s id="${name}"><label for="${name}">${name}</label>`).join("")}</form>`;

PAGES["/report"] = `<button onclick="fetch('/wait?1500').then(()=>document.body.append('Total 42'))">Show</button>`;
// A click whose page is left while its answer is awaited, for one where a dot pulses for good (Wikipedia's menu).
PAGES["/opens"] = `<button onclick="fetch('/wait?600').then(()=>location.href='/dot')">Read</button>`;
PAGES["/dot"] = `<title>Dot</title><style>@keyframes p{to{opacity:.2}}i{display:block;width:12px;height:12px;background:#36c;animation:p 1s infinite}</style><i></i><h1>Article</h1>`;
// A card that opens over what is below a link while the pointer is on it, and closes a moment after it left (Wikipedia, shop menus).
PAGES["/cards"] = `<title>Cards</title><style>#card{position:absolute;left:0;top:30px;width:300px;height:120px;background:#eee}button{position:absolute;left:20px;top:60px}</style><a href="#one" id=a>Queensland</a><button onclick="window.pressed=(window.pressed||0)+1">Below</button><script>let t;a.onmouseenter=()=>{clearTimeout(t);if(!window.card)document.body.insertAdjacentHTML('beforeend','<div id=card>About Queensland</div>')};a.onmouseleave=()=>{t=setTimeout(()=>window.card?.remove(),300)}</script>`;
PAGES["/stream"] = `<button onclick="fetch('/never')">Show</button><p>All here</p>`;
// A shop that calls its own site over and over, and a page with a part marked busy for good.
PAGES["/shop"] = `<h1>All here</h1><button>Show</button><script>let n=0;const more=()=>fetch('/wait?300&'+n++).then(more);more()</script><div style="height:3000px"></div>`;
PAGES["/busy"] = `<h1>All here</h1><div aria-busy=true style="height:20px">Feed</div><button>Show</button><div style="height:3000px"></div>`;
PAGES["/list"] = `<select aria-label="Shipping"><option>Standard</option><option>Heavy</option></select>`;

/** Each case in a tab and session of its own, a few at a time in one browser. */
async function withPages(...cases) {
  const browser = discoverBrowserExecutable({ family: "chrome", env: process.env });
  if (!browser) { test.skip("Chrome is unavailable"); return; }
  const root = temporaryRoot("step-waits"), store = openProfileStore(`${root.root}/identities`), identity = createNewtonIdentity(store, { browserFamily: "chrome" });
  const fixture = http.createServer((request, response) => {
    const wait = /^\/wait\?(\d+)/u.exec(request.url);
    if (request.url === "/never") return;
    if (wait) { setTimeout(() => response.end("ok"), Number(wait[1])); return; }
    response.setHeader("content-type", "text/html; charset=utf-8");
    response.end(`<!doctype html><style>html{scrollbar-width:none}</style><body>${(PAGES[request.url] ?? "").replace("APP", `http://localhost:${fixture.address().port}`)}`);
  });
  await new Promise(resolve => fixture.listen(0, "127.0.0.1", resolve));
  const connection = await ownedEngineConnection({ executablePath: browser.path, browserFamily: "chrome", profileStore: store, identityId: identity.id, ephemeralIdentity: true });
  const origin = `http://127.0.0.1:${fixture.address().port}`, executor = new PageExecutor(connection);
  try {
    await executor.start(`${origin}/still`, { timeoutMs: 15_000 });
    const engine = new SessionEngine("step-waits", executor);
    const act = async (action, observe = "none") => {
      const from = performance.now(), receipt = await engine.submit({ commandId: engine.nextCommandId, action, observe, maxBytes: 8192 });
      return { receipt, ms: performance.now() - from };
    };
    const steps = (...list) => act({ kind: "sequence", steps: list });
    const go = path => ({ kind: "navigate", url: origin + path }), click = name => ({ kind: "click", target: { kind: "semantic", role: "button", name } });
    const value = async expression => (await executor.send(executor.directory.binding(executor.bindPage(), 1), "Runtime.evaluate", { expression, returnByValue: true })).result.value;
    for (const run of cases) await run({ act, steps, go, click, value, engine });
  } finally { await executor.close(); await connection.close(); fixture.closeAllConnections(); await new Promise(resolve => fixture.close(resolve)); await root.remove(); }
}
const completed = ({ receipt }) => assert.equal(receipt.reason, "completed", JSON.stringify(receipt));

test("a step waits until its control is there, uncovered and usable, and presses it once", { timeout: 60_000 }, () => withPages(async ({ steps, go, click, value }) => {
  for (const [path, name] of [["/late", "Export"], ["/fetched", "Export"], ["/covered", "Publish"], ["/disabled", "Save"]]) {
    const done = await steps(go(path), click(name));
    completed(done); assert.equal(await value("window.pressed"), 1, path);
    assert.ok(done.receipt.steps[1].waitedMs >= 1_000, JSON.stringify(done.receipt.steps));
  }
}, async ({ act, go, click, steps }) => {
  // In an app from another site, by its name.
  completed(await act(go("/shell"))); completed(await act(click("Create")));
  // The page it leads to has a control of the same name as the one it leaves.
  const led = await steps(go("/leaves"), click("Open"), click("Continue"));
  completed(led); assert.ok(led.ms >= 900, "the new page's button, which comes later");
}));

test("a wrong name is told once the page has nothing more to bring", { timeout: 60_000 }, () => withPages(async ({ act, steps, go, click }) => {
  const wrong = await steps(go("/still"), click("Send"));
  assert.equal(wrong.receipt.errorCode, "not_found"); assert.ok(wrong.ms < 8_000, `${wrong.ms} ms`);
  // With the page still since before, there is nothing to wait for.
  const again = await act(click("Send"));
  assert.equal(again.receipt.errorCode, "not_found"); assert.ok(again.ms < 2_500, `${again.ms} ms`);
  assert.equal(again.receipt.dispatch, "not_started");
}));

test("the same control named again is pressed after the first press did its work", { timeout: 60_000 }, () => withPages(async ({ steps, go, click, value }) => {
  completed(await steps(go("/wizard"), click("Next"), click("Next"), click("Next")));
  assert.deepEqual(JSON.parse(await value("JSON.stringify(window.asked)")), [1, 2, 3]);
}));

test("the picture after a step shows what the step set off, and is not held up by another company's server", { timeout: 60_000 }, () => withPages(async ({ act, go, click, value }) => {
  completed(await act(go("/results")));
  const shown = await act(click("Show"), "screenshot");
  completed(shown); assert.equal(shown.receipt.observation.state, "available", JSON.stringify({ ...shown.receipt.observation, imageData: "" }));
  assert.equal(await value("document.body.style.background"), "rgb(255, 0, 0)"); assert.equal(shown.receipt.observation.loading, undefined);
  completed(await act(go("/analytics")));
  const free = await act(click("Show"), "screenshot");
  completed(free); assert.ok(free.ms < 3_000, `${free.ms} ms`);
}));

test("a page that comes while the one before it is waited for is waited for as a new one", { timeout: 60_000 }, () => withPages(async ({ act, go, click, value }) => {
  for (const seen of ["screenshot", "document"]) {
    completed(await act(go("/opens")));
    const read = await act(click("Read"), seen);
    completed(read); assert.equal(await value("document.title"), "Dot", seen);
    assert.ok(read.ms < 5_000, `${seen}: ${read.ms} ms`);
  }
}));

test("a card that only the pointer left behind holds open gives way to the next click, one hovered for or open for good does not", { timeout: 60_000 }, () => withPages(async ({ act, go, click, value }) => {
  const link = { kind: "semantic", role: "link", name: "Queensland" };
  completed(await act(go("/cards"))); completed(await act({ kind: "click", target: link }));
  assert.equal(await value("Boolean(window.card)"), true);
  const next = await act(click("Below"));
  completed(next); assert.equal(await value("window.pressed"), 1); assert.ok(next.ms < 3_000, `${next.ms} ms`);
  // Hovered on purpose: what that holds open stays.
  completed(await act(go("/cards"))); completed(await act({ kind: "hover", target: link }));
  const held = await act(click("Below"));
  assert.deepEqual([held.receipt.errorCode, held.receipt.dispatch, await value("Boolean(window.card)"), await value("window.pressed")], ["target_covered", "not_started", true, undefined], JSON.stringify(held.receipt));
  // A dialog stays whatever the pointer does: refused, with nothing pressed.
  completed(await act(go("/cards"))); completed(await act({ kind: "click", target: link }));
  await value("a.onmouseleave=null,1");
  const covered = await act(click("Below"));
  assert.deepEqual([covered.receipt.errorCode, covered.receipt.dispatch, await value("window.pressed")], ["target_covered", "not_started", undefined], JSON.stringify(covered.receipt));
}));

test("a wait for something to go does not pass before it came", { timeout: 60_000 }, () => withPages(async ({ steps, go, click, value }) => {
  completed(await steps(go("/publish"), click("Publish"), { kind: "wait_for", text: "Publishing", state: "hidden" }));
  assert.equal(await value("document.querySelector('b').textContent"), "Published");
}));

test("a radio stacked out of sight under others is chosen by its label", { timeout: 60_000 }, () => withPages(async ({ act, steps, go, value }) => {
  completed(await steps(go("/sort"), { kind: "click", target: { kind: "semantic", role: "radio", name: "Price low" } }));
  assert.equal(await value("document.querySelector(':checked').id"), "Price low");
  completed(await act({ kind: "check", target: { kind: "semantic", role: "radio", name: "Newest" } }));
  assert.equal(await value("document.querySelector(':checked').id"), "Newest");
}));

test("text and pictures read after a step show what it set off, and a request that never ends holds up one of them", { timeout: 60_000 }, () => withPages(async ({ act, go, click, engine }) => {
  completed(await act(go("/report")));
  assert.match((await act(click("Show"), "document")).receipt.observation.text, /Total 42/u);
  completed(await act(go("/report"))); completed(await act(click("Show")));
  assert.match((await engine.observe({ mode: "document" })).text, /Total 42/u);
  completed(await act(go("/stream"))); completed(await act(click("Show")));
  const timed = async () => { const from = performance.now(), read = await engine.observe({ mode: "document" }); return { read, ms: performance.now() - from }; };
  const first = await timed(), second = await timed();
  assert.equal(first.read.loading, true); assert.ok(first.ms < 7_000, `${first.ms} ms`); assert.ok(second.ms < 1_000, `${second.ms} ms`);
}));

test("after a wait that was met the page is read at once, whatever else it loads", { timeout: 60_000 }, () => withPages(async ({ act, steps, go, click, engine }) => {
  const there = { text: "All here" };
  const timed = async work => { const from = performance.now(), result = await work(); return { result, ms: performance.now() - from }; };
  for (const waits of [() => steps(go("/stream"), click("Show"), { kind: "wait_for", ...there }), () => act({ ...click("Show"), waitFor: there })]) {
    completed(await waits());
    const read = await timed(() => engine.observe({ maxBytes: 8192 }));
    assert.equal(read.result.state, "available", JSON.stringify(read.result)); assert.equal(read.result.loading, true);
    assert.ok(read.ms < 2_500, `${read.ms} ms`);
  }
  const pictured = await act({ ...click("Show"), waitFor: there }, "screenshot");
  completed(pictured); assert.ok(pictured.ms < 3_000, `${pictured.ms} ms`);
  // Pressed again at once, it waits for the first press, but not for a request that never ends.
  const twice = await steps(click("Show"), click("Show"));
  completed(twice); assert.ok(twice.ms > 4_000 && twice.ms < 8_000, `${twice.ms} ms`);
}));

test("a look after opening, scrolling or hovering is not held up by a page that never rests", { timeout: 60_000 }, () => withPages(...["/shop", "/busy"].map(path => async ({ act, go, engine }) => {
  for (const [step, most] of [[go(path), 2_600], [{ kind: "scroll", x: 0, y: 200 }, 2_600], [{ kind: "hover", target: { kind: "selector", selector: "button" } }, 2_600]]) {
    completed(await act(step));
    const from = performance.now(), read = await engine.observe({ maxBytes: 8192 }), ms = performance.now() - from;
    assert.equal(read.state, "available", JSON.stringify(read)); assert.ok(ms < most, `${path} ${step.kind} ${ms} ms`);
  }
  // Long after the last press, its requests alone promise no new control.
  if (path !== "/shop") return;
  await new Promise(resolve => setTimeout(resolve, 10_200));
  const wrong = await act({ kind: "click", target: { kind: "semantic", role: "button", name: "Send" } });
  assert.equal(wrong.receipt.errorCode, "not_found"); assert.ok(wrong.ms < 4_000, `${wrong.ms} ms`);
})));

test("a click on a native list says its options show in no picture", { timeout: 60_000 }, () => withPages(async ({ act, go }) => {
  completed(await act(go("/list")));
  const { receipt } = await act({ kind: "click", target: { kind: "semantic", role: "combobox", name: "Shipping" } });
  completed({ receipt }); assert.match(receipt.steps[0].list, /select/u);
}));
