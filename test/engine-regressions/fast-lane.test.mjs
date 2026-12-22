import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";

import { temporaryRoot } from "../../scripts/prototypes/support.mjs";
import { discoverBrowserExecutable } from "../../apps/mcp-server/src/browser-runtime/browser-discovery.ts";
import { createNewtonIdentity, openProfileStore } from "../../apps/mcp-server/src/browser-runtime/profile-store.ts";
import { EngineHost, ownedEngineConnection } from "../../apps/mcp-server/src/browser-runtime/engine-host.ts";
import { handleEngineMcp } from "../../apps/mcp-server/src/engine-mcp.ts";
import { readAXSnapshot } from "../../packages/driver/src/ax-snapshot.ts";
import { readAXControls } from "../../packages/driver/src/control-reader.ts";
import { PageExecutor } from "../../packages/driver/src/page-executor.ts";
import { SessionEngine } from "../../packages/driver/src/session-engine.ts";

// Each frame is replaced soon after it loads, as a rotating ad is; on a busy machine a fixed clock would never let one load.
const churn = (host, port, ms) => `<script>(function next(){document.getElementById('churn')?.remove();const f=document.createElement('iframe');f.id='churn';f.onload=()=>setTimeout(next,${ms});f.src='http://${host}:${port}/tiny?'+Math.random();document.body.append(f);})()</script>`;
const LONG = `<!doctype html><title>Long</title><nav>${Array.from({ length: 40 }, (_, i) => `<a href="/nav/${i}">Nav ${i}</a>`).join("")}</nav>
<main style="display:contents">${'<div role="group">'.repeat(8)}${Array.from({ length: 300 }, (_, i) => `<section><h2>Part ${i}</h2><p>Words <i>and</i> more words.</p></section>`).join("")}
<a href="/deep">Deep link</a><button>Deep button</button><button hidden>Hidden button</button><div aria-hidden="true"><button>Unread button</button></div><div inert><button>Inert button</button></div>
<label>Email <input type="email"></label><div role="switch" aria-checked="false" tabindex="0">Alerts</div><open-box></open-box><closed-box></closed-box>${"</div>".repeat(8)}</main>
<script>customElements.define('open-box',class extends HTMLElement{constructor(){super();this.attachShadow({mode:'open'}).innerHTML='<button>Open root button</button>'}});
if(location.search==='?closed')customElements.define('closed-box',class extends HTMLElement{constructor(){super();this.attachShadow({mode:'closed'}).innerHTML='<button>Closed root button</button>'}});</script>`;
const FORM = `<!doctype html><title>Form</title><h1>Form</h1><label><input type="checkbox" id="a" onclick="window.clicks=(window.clicks||0)+1"> Agree</label>
<div role="switch" id="s" aria-checked="false" tabindex="0" onclick="this.setAttribute('aria-checked',String(this.getAttribute('aria-checked')!=='true'))">Alerts</div>
<button id="b" onclick="document.title='Pressed'">Press</button><a href="/next">Next</a>
<style>#late{opacity:0}#late.on{opacity:1;transition:opacity .2s}</style>`;

// The page moves its button the first time the pointer is over it, as late content above a button does.
const SHIFT = `<!doctype html><title>Shift</title><div id="late"></div><button id="b" onclick="window.hits=(window.hits||0)+1" onmouseover="document.getElementById('late').style.height='140px'">Buy</button>
<div style="position:relative;margin-top:200px"><button>Under</button><div id="cover" style="position:absolute;inset:0;background:#fff">Notice</div></div>`;

// A plain search box the page swaps for its scripted one, with the same name, another role and the text carried over: on
// focus after `ms`, on the first key when `key` is set, or (`gap`) on input, with the focus following only that much later.
const SWAP = `<!doctype html><title>Swap</title><form onsubmit="event.preventDefault();document.title='Found '+document.querySelector('input').value"><input type="search" aria-label="Search shop"></form>
<script>const at=new URLSearchParams(location.search),gap=at.get('gap'),old=document.querySelector('input');
const swap=()=>{const next=document.createElement('input');next.type='search';next.setAttribute('role','combobox');next.setAttribute('aria-label','Search shop');next.setAttribute('aria-expanded','false');next.value=old.value;old.replaceWith(next);gap?setTimeout(()=>next.focus(),Number(gap)):next.focus();};
old.addEventListener(gap?'input':at.has('key')?'keydown':'focus',()=>gap||at.has('key')?swap():setTimeout(swap,Number(at.get('ms'))),{once:true});</script>`;

async function withPage(run) {
  const browser = discoverBrowserExecutable({ family: "chrome", env: process.env });
  if (!browser) { test.skip("Chrome is unavailable"); return; }
  const root = temporaryRoot("fast-lane");
  const store = openProfileStore(`${root.root}/identities`);
  const identity = createNewtonIdentity(store, { browserFamily: "chrome" });
  const fixture = http.createServer((request, response) => {
    const url = new URL(request.url, "http://fixture"), port = fixture.address().port;
    response.setHeader("content-type", "text/html; charset=utf-8");
    if (url.pathname === "/file.csv") { response.setHeader("content-disposition", 'attachment; filename="prices.csv"'); response.end("a,b\n"); return; }
    const app = `<title>App</title><button onclick="window.hits=(window.hits||0)+1">Customize</button><a href="/file.csv">Download prices</a>${churn("[::1]", port, 60)}`;
    response.end(url.pathname === "/long" ? LONG : url.pathname === "/form" ? FORM : url.pathname === "/shift" ? SHIFT : url.pathname === "/swap" ? SWAP : url.pathname === "/next" ? "<title>Next</title><h1>Next page</h1>" : url.pathname === "/tiny" ? "<button>tiny</button>" : url.pathname === "/app" ? app
      : `<title>Admin</title><button>Save</button>${churn("localhost", port, 50)}<iframe style="width:600px;height:300px" src="http://localhost:${port}/app"></iframe>`);
  });
  await new Promise(resolve => fixture.listen(0, "::", resolve));
  const owned = await ownedEngineConnection({ executablePath: browser.path, browserFamily: "chrome", profileStore: store, identityId: identity.id, ephemeralIdentity: true, downloadDirectory: `${root.root}/downloads` });
  const executor = new PageExecutor(owned);
  const origin = `http://127.0.0.1:${fixture.address().port}`;
  try {
    await executor.start(`${origin}/form`, { timeoutMs: 15_000 });
    const engine = new SessionEngine("fast-lane", executor);
    const act = (action, options = {}) => engine.submit({ commandId: engine.nextCommandId, action, timeoutMs: 12_000, maxBytes: 8192, observe: "none", ...options });
    const evaluate = async expression => (await executor.send(executor.directory.binding(executor.bindPage(), 1), "Runtime.evaluate", { expression, returnByValue: true })).result.value;
    await run({ origin, executor, engine, act, evaluate, owned });
  } finally {
    await executor.close().catch(() => undefined);
    fixture.close(); fixture.closeAllConnections();
    root.remove();
  }
}
const button = name => ({ kind: "semantic", role: "button", name });

test("a click by name works while embedded frames keep coming and going, and a frame's download is recorded", { timeout: 90_000 }, async () => {
  await withPage(async ({ origin, executor, act }) => {
    assert.equal((await act({ kind: "navigate", url: `${origin}/` })).reason, "completed");
    for (const name of ["Customize", "Save", "Customize"]) {
      const clicked = await act({ kind: "click", target: button(name) });
      assert.equal(clicked.reason, "completed", JSON.stringify(clicked));
    }
    const missing = await act({ kind: "click", target: button("No such button") });
    assert.equal(missing.dispatch, "not_started", "a target that is not there is still refused");
    const download = await act({ kind: "click", target: { kind: "semantic", role: "link", name: "Download prices" } });
    assert.equal(download.reason, "completed", JSON.stringify(download));
    const listed = () => executor.downloads.list(5).downloads;
    for (const deadline = Date.now() + 5000; Date.now() < deadline && listed()[0]?.state !== "completed";) await new Promise(resolve => setTimeout(resolve, 50));
    assert.deepEqual(listed().map(item => [item.filename, item.state]), [["prices.csv", "completed"]]);
  });
});

test("a click follows a button the page moved under the pointer, and a covered one is refused at once", { timeout: 60_000 }, async () => {
  await withPage(async ({ origin, act, evaluate }) => {
    assert.equal((await act({ kind: "navigate", url: `${origin}/shift` })).reason, "completed");
    const moved = await act({ kind: "click", target: button("Buy") });
    assert.equal(moved.reason, "completed", JSON.stringify(moved));
    assert.equal(await evaluate("window.hits"), 1, "pressed once, where the button went");
    const covered = await act({ kind: "click", target: button("Under") });
    assert.equal(covered.errorCode, "target_covered", JSON.stringify(covered));
    assert.equal(covered.dispatch, "not_started");
  });
});

test("a field the page swaps for its scripted one is filled, and Enter waits for the focus it hands over", { timeout: 60_000 }, async () => {
  await withPage(async ({ origin, act, evaluate }) => {
    const fill = { kind: "fill", target: { kind: "semantic", role: "searchbox", name: "Search shop" }, value: "tea" };
    for (const ms of [0, 2, 5, 10, 20, 40]) {
      const done = await act({ kind: "sequence", steps: [{ kind: "navigate", url: `${origin}/swap?ms=${ms}` }, fill, { kind: "wait_for", target: { kind: "semantic", role: "combobox", name: "Search shop" }, state: "visible", timeoutMs: 3000 }] });
      assert.equal(done.postcondition.state, "met", `${ms} ms: ${JSON.stringify(done)}`);
      assert.equal(await evaluate("document.querySelector('input').value"), "tea");
    }
    // While nothing has the focus, and in the middle of the keystroke itself.
    for (const when of ["gap=250", "key=1"]) {
      const entered = await act({ kind: "sequence", steps: [{ kind: "navigate", url: `${origin}/swap?${when}` }, fill, { kind: "press", keys: ["Enter"] }, { kind: "wait_for", title: "Found tea", timeoutMs: 3000 }] }, { observe: "local" });
      assert.equal(entered.postcondition.state, "met", `${when}: ${JSON.stringify(entered)}`);
      assert.equal(entered.observation.title, "Found tea");
    }
    // A field that left for good, as in a dialog that closed, hands its focus to nobody: the key goes to the page.
    assert.equal((await act({ kind: "fill", target: { kind: "semantic", role: "combobox", name: "Search shop" }, value: "mug" })).reason, "completed");
    await evaluate("document.querySelector('input').remove();addEventListener('keydown',event=>{document.title='Key '+event.key})");
    const closed = await act({ kind: "press", keys: ["Escape"] });
    assert.equal(closed.reason, "completed", JSON.stringify(closed));
    assert.equal(await evaluate("document.title"), "Key Escape");
  });
});

test("an action returns the page's picture, whose points click_at takes", { timeout: 60_000 }, async () => {
  await withPage(async ({ origin, act, evaluate }) => {
    const pressed = await act({ kind: "click", target: button("Press") }, { observe: "screenshot", maxBytes: 2048 });
    assert.equal(pressed.observation.state, "available", JSON.stringify(pressed).slice(0, 400));
    assert.ok(pressed.observation.imageData.length > 1000);
    const box = await evaluate("(()=>{const r=document.getElementById('a').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()");
    const point = await act({ kind: "click_at", captureId: pressed.observation.provenance.captureId, ...box });
    assert.equal(point.reason, "completed", JSON.stringify(point));
    assert.equal(await evaluate("document.getElementById('a').checked"), true);
    const moved = await act({ kind: "click", target: { kind: "semantic", role: "link", name: "Next" } }, { observe: "screenshot" });
    assert.equal(moved.observation.url, `${origin}/next`, "the picture is of the page the click led to");
    assert.equal(moved.observation.loading, undefined);
  });
});

test("a command sent with afterPrevious runs on a success and stops after a failure", { timeout: 60_000 }, async () => {
  await withPage(async ({ engine, act, evaluate }) => {
    // All queued before any receipt is read, as a model writing several calls in one turn sends them.
    const chain = [button("Press"), button("Missing"), button("Press")].map((target, index) => act({ kind: "click", target }, { afterPrevious: true, observe: index === 2 ? "local" : "none" }));
    const [first, second, third] = await Promise.all(chain);
    assert.equal(first.reason, "completed", JSON.stringify(first));
    assert.equal(second.errorCode, "not_found");
    assert.deepEqual([third.reason, third.errorCode, third.dispatch, third.observation.state], ["rejected", "previous_failed", "not_started", "none"]);
    assert.equal(engine.nextCommandId, 4, "a stopped command still uses its id");
    const fresh = await act({ kind: "check", target: { kind: "selector", selector: "#a" } });
    assert.equal(fresh.postcondition.state, "met", "a command without afterPrevious runs");
    // A document the previous command opened is the one the next acts on.
    const [, heading] = await Promise.all([act({ kind: "click", target: { kind: "semantic", role: "link", name: "Next" }, waitFor: { title: "Next" } }), act({ kind: "wait_for", text: "next PAGE" }, { afterPrevious: true })]);
    assert.equal(heading.postcondition.state, "met", JSON.stringify(heading));
    assert.equal(await evaluate("document.title"), "Next");
  });
});

test("check and uncheck set a state instead of toggling it", { timeout: 60_000 }, async () => {
  await withPage(async ({ act, evaluate }) => {
    for (const [selector, kind, state] of [["#a", "check", true], ["#a", "check", true], ["#a", "uncheck", false], ["#s", "check", true], ["#s", "check", true], ["#s", "uncheck", false]]) {
      const result = await act({ kind, target: { kind: "selector", selector } });
      assert.equal(result.postcondition.state, "met", `${kind} ${selector}: ${JSON.stringify(result)}`);
      assert.equal(await evaluate(`(e=>e.checked??e.getAttribute('aria-checked')==='true')(document.querySelector(${JSON.stringify(selector)}))`), state);
    }
    assert.equal(await evaluate("window.clicks"), 2, "a box already in the state was not clicked");
    assert.equal((await act({ kind: "check", target: { kind: "selector", selector: "#b" } })).errorCode, "target_not_editable");
  });
});

test("a long page's controls come from one DOM pass, as the role queries name them", { timeout: 60_000 }, async () => {
  await withPage(async ({ origin, executor, act, owned }) => {
    const read = async world => {
      const page = executor.bindPage(), route = executor.directory.route(executor.directory.binding(page, 1));
      let queries = 0, passes = 0;
      const snapshot = await readAXSnapshot((method, params) => { if (method === "Accessibility.queryAXTree") queries++; if (method === "Runtime.evaluate") passes++; return owned.wire.send(method, params, route); }, page.frameId, undefined, undefined, undefined, false, world && (() => executor.readonlyWorlds.context(executor.directory.binding(page, 1))));
      return { queries, passes, names: readAXControls(snapshot.nodes, undefined, true).controls.map(item => `${item.view.role} ${item.view.name}`).sort() };
    };
    await act({ kind: "navigate", url: `${origin}/long` });
    const direct = await read(true), queried = await read(false);
    assert.deepEqual([direct.queries, direct.passes], [0, 1]);
    assert.ok(queried.queries > 0);
    assert.deepEqual(direct.names, queried.names);
    for (const name of ["button Deep button", "button Open root button", "link Deep link", "textbox Email", "switch Alerts"]) assert.ok(direct.names.includes(name), name);
    assert.ok(!direct.names.some(name => /Hidden|Unread|Inert/u.test(name)));
    // The DOM cannot see into a closed shadow root, so such a page is read through the queries.
    await act({ kind: "navigate", url: `${origin}/long?closed` });
    const closed = await read(true);
    assert.ok(closed.queries > 0);
    assert.ok(closed.names.includes("button Closed root button"));
  });
});

test("the picture an action asked for is an image beside the receipt, not part of its text budget", { timeout: 60_000 }, async () => {
  await withPage(async ({ engine }) => {
    const host = Object.create(EngineHost.prototype, { session: { value: () => engine } });
    const reply = await handleEngineMcp(host, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "browser.act", arguments: { sessionId: "s", command: { commandId: 1, action: { kind: "tap", target: "#b" }, observe: "screenshot", maxBytes: 2048 } } } }, { signal: new AbortController().signal });
    assert.deepEqual(reply.result.content.map(part => part.type), ["image", "text"]);
    const receipt = JSON.parse(reply.result.content[1].text);
    assert.equal(receipt.observation.imageData, undefined);
    assert.equal(receipt.normalized.length, 2);
  });
});
