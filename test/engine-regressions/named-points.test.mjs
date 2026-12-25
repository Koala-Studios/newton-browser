import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";

import { temporaryRoot } from "../../scripts/prototypes/support.mjs";
import { discoverBrowserExecutable } from "../../apps/mcp-server/src/browser-runtime/browser-discovery.ts";
import { createNewtonIdentity, openProfileStore } from "../../apps/mcp-server/src/browser-runtime/profile-store.ts";
import { EngineHost, ownedEngineConnection } from "../../apps/mcp-server/src/browser-runtime/engine-host.ts";
import { handleEngineMcp } from "../../apps/mcp-server/src/engine-mcp.ts";

// An approval for a click made from a picture could only show a position: nothing said beforehand which control it was
// for, and nothing held the click to that control. An embedding host asks exactly this way (observe mode geometry with a
// point, then click_at with expectedRef).
const PAGE = `<!doctype html><meta charset="utf-8"><title>Points</title><style>html{scrollbar-width:none}body{margin:0;font:16px sans-serif}button{font:inherit}</style>
<div id="top"></div>
<button id="publish" style="display:block;margin:10px;width:160px;height:40px;cursor:default" onclick="log('publish')"><span style="cursor:pointer;display:inline-block">Publish</span></button>
<button id="trash" aria-label="Remove item" style="display:block;margin:10px;width:60px;height:40px;cursor:default" onclick="log('trash')"><x-icon style="display:inline-block;width:20px;height:20px;background:#c00"></x-icon></button>
<div role="tablist"><div role="tab" id="tab" tabindex="0" style="display:inline-block;padding:8px" onclick="log('tab')">Drafts <span id="cross" onclick="event.stopPropagation();log('cross')">x</span></div></div>
<label id="agree" style="display:inline-block;padding:6px"><input type="checkbox" id="box" onclick="log('box')"> Agree</label>
<div id="card" style="cursor:pointer;width:200px;height:30px" onclick="log('card')"><div>Open details</div></div>
<x-button id="closed" onclick="log('closed')">Archive</x-button>
<main tabindex="-1"><p id="text" style="margin:10px">Nothing to press here</p></main>
<canvas id="c" width="200" height="60" style="display:block" onclick="log('canvas')"></canvas>
<div id="row" style="position:relative;width:300px;height:40px;cursor:pointer" onclick="log('row')">Order 1001</div>
<iframe id="frame" src="/inner" style="border:3px solid;padding:4px;width:300px;height:90px"></iframe><div style="height:2000px"></div>
<script>window.done=[];const log=what=>window.done.push(what);const $=id=>document.getElementById(id);
customElements.define('x-button',class extends HTMLElement{constructor(){super();this.attachShadow({mode:'closed'}).innerHTML='<button style="width:120px;height:30px"><slot></slot></button>';}});
const x=$('c').getContext('2d');x.fillStyle='#39c';x.fillRect(0,0,200,60);
const banner=h=>{$('top').style.height=h+'px'};</script>`;
const INNER = `<!doctype html><title>Inner</title><style>html{scrollbar-width:none}body{margin:0}</style><button style="margin:10px;width:120px;height:40px" onclick="window.hits=(window.hits||0)+1">Pay</button>`;

test("a point is named before it is pressed, and the press is held to that name", { timeout: 60_000 }, async t => {
  const browser = discoverBrowserExecutable({ family: "chrome", env: process.env });
  if (!browser) { t.skip("Chrome is unavailable"); return; }
  const root = temporaryRoot("named-points");
  const store = openProfileStore(`${root.root}/identities`), identity = createNewtonIdentity(store, { browserFamily: "chrome" });
  const fixture = http.createServer((request, response) => { response.setHeader("content-type", "text/html; charset=utf-8"); response.end(request.url.startsWith("/inner") ? INNER : PAGE); });
  await new Promise(resolve => fixture.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${fixture.address().port}/`;
  const host = new EngineHost(() => ownedEngineConnection({ executablePath: browser.path, browserFamily: "chrome", profileStore: store, identityId: identity.id, ephemeralIdentity: true }));
  try {
    let id = 0;
    const call = async (name, args) => JSON.parse((await handleEngineMcp(host, { jsonrpc: "2.0", id: ++id, method: "tools/call", params: { name, arguments: args } }, { signal: new AbortController().signal })).result.content.at(-1).text);
    const { sessionId } = await call("browser.session.start", { url });
    const executor = host.executors.get(sessionId);
    const act = async (action, observe = "none") => call("browser.act", { sessionId, command: { commandId: host.session(sessionId).nextCommandId, action, observe } });
    const evaluate = async expression => (await executor.send(executor.directory.binding(executor.bindPage(), 1), "Runtime.evaluate", { expression, returnByValue: true })).result.value;
    const middle = selector => evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()`);
    /** The page anew, a picture of it, and the middle of `selector` on that picture. */
    const picture = async (selector, before = "0") => {
      await act({ kind: "navigate", url });
      await evaluate(before);
      const { observation } = await call("browser.screenshot", { sessionId });
      const [x, y] = Array.isArray(selector) ? selector : await middle(selector);
      return { captureId: observation.provenance.captureId, x, y };
    };
    const ask = async point => (await call("browser.observe", { sessionId, mode: "geometry", point })).observation;
    const press = async (point, expectedRef) => act({ kind: "click_at", ...point, expectedRef });

    for (const [selector, hit, done] of [
      ["#publish span", { role: "button", name: "Publish" }, "publish"],
      ["#trash", { role: "button", name: "Remove item" }, "trash"],
      ["#cross", { role: "generic", name: "x" }, "cross"],
      ["#tab", { role: "tab", name: "Drafts x" }, "tab"],
      ["#agree", { role: "checkbox", name: "Agree" }, "box"],
      ["#card", { role: "generic", name: "Open details" }, "card"],
      ["#closed", { role: "button", name: "Archive" }, "closed"],
      ["#c", { role: "Canvas", name: "", near: "Nothing to press here" }, "canvas"],
    ]) {
      const point = await picture(selector === "#agree" || selector === "#tab" ? await (async () => { const r = await evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return [r.left+${selector === "#tab" ? 12 : "r.width-8"},r.top+r.height/2]})()`); return r; })() : selector);
      const seen = await ask(point);
      assert.deepEqual(seen.hit, hit, `${selector}: ${JSON.stringify(seen).slice(0, 700)}`);
      assert.deepEqual([seen.scope, seen.provenance.captureId, seen.provenance.x, seen.provenance.y], ["target", point.captureId, point.x, point.y]);
      assert.deepEqual(await evaluate("done"), [], "asking presses nothing");
      const receipt = await press(point, seen.geometry.scope.ref);
      assert.equal(receipt.reason, "completed", `${selector}: ${JSON.stringify(receipt).slice(0, 700)}`);
      assert.deepEqual(receipt.steps[0].hit, { ...hit, ref: seen.geometry.scope.ref }, "the receipt names it alike");
      assert.deepEqual(await evaluate("done"), selector === "#agree" ? ["box"] : [done], selector);
    }

    // Where nothing can be pressed, it says so by naming the text there and no control.
    assert.deepEqual((await ask(await picture("#text"))).hit, { role: "paragraph", name: "", near: "Nothing to press here" });

    // The ref is the one a plain read gives the control, and the page stamp the one the page list gives.
    let point = await picture("#publish");
    let seen = await ask(point);
    const listed = (await call("browser.observe", { sessionId })).observation.nodes.find(node => node.name === "Publish");
    assert.equal(seen.geometry.scope.ref, listed.ref);
    const [page] = (await call("browser.pages.list", { sessionId })).pages;
    assert.deepEqual([seen.page.pageId, seen.page.documentGeneration], [page.pageId, page.documentGeneration]);

    // It moved, or left the view: the control the click will follow is the one named, and named without scrolling.
    await evaluate("banner(150);scrollTo(0,900)");
    seen = await ask(point);
    assert.deepEqual([seen.hit, seen.geometry.scope.ref, await evaluate("scrollY")], [{ role: "button", name: "Publish" }, listed.ref, 900]);
    let receipt = await press(point, listed.ref);
    assert.deepEqual([receipt.reason, receipt.steps[0].followed, await evaluate("done")], ["completed", true, ["publish"]], JSON.stringify(receipt).slice(0, 700));

    // A closed component out of view has the same name and ref as in view.
    point = await picture("#closed");
    const inView = await ask(point);
    await evaluate("scrollTo(0,900)");
    seen = await ask(point);
    assert.deepEqual([seen.hit, seen.geometry.scope.ref], [inView.hit, inView.geometry.scope.ref]);

    // Another control than the one approved is not pressed, and nothing is sent.
    point = await picture("#publish");
    const other = (await call("browser.observe", { sessionId })).observation.nodes.find(node => node.name === "Remove item").ref;
    receipt = await press(point, other);
    assert.deepEqual([receipt.errorCode, receipt.dispatch, await evaluate("done")], ["stale_target", "not_started", []]);
    assert.match(receipt.detail, /button "Publish"/u);

    // A button that comes up under the pointer is not what was named.
    point = await picture("#row", "$('row').addEventListener('mouseover',()=>$('row').insertAdjacentHTML('beforeend','<button aria-label=\"Delete\" style=\"position:absolute;inset:0;opacity:.5\" onclick=\"event.stopPropagation();log(1)\"></button>'),{once:true})");
    seen = await ask(point);
    assert.equal(seen.hit.name, "Order 1001");
    receipt = await press(point, seen.geometry.scope.ref);
    assert.deepEqual([receipt.errorCode, await evaluate("done")], ["stale_target", []], JSON.stringify(receipt).slice(0, 700));

    // It stopped taking clicks and another lies under it, or a dialog covers it: the page is not what was approved, and the
    // look for a way round it pressed nothing.
    for (const [change, by] of [["const b=$('publish'),under=b.cloneNode();under.id='';under.textContent='Other';under.style.cssText+=';position:absolute;left:0;top:0';b.before(under);b.style.cssText+=';position:relative;pointer-events:none'", /button "Other"/u],
      ["document.body.insertAdjacentHTML('beforeend','<div role=dialog style=\"position:fixed;inset:0;background:#fff\">Cookies</div>')", /Cookies/u]]) {
      point = await picture("#publish");
      seen = await ask(point);
      await evaluate(change);
      receipt = await press(point, seen.geometry.scope.ref);
      assert.deepEqual([receipt.errorCode, receipt.dispatch, receipt.reason, await evaluate("done")], ["stale_target", "not_started", "rejected", []], JSON.stringify(receipt).slice(0, 700));
      assert.match(receipt.detail, by);
    }

    // A control scrolled to and found covered was not pressed either.
    await act({ kind: "navigate", url });
    await evaluate("document.body.insertAdjacentHTML('beforeend','<button id=low onclick=log(9)>Low</button><div style=\"position:fixed;inset:0;background:#fff\">Cookies</div>')");
    receipt = await act({ kind: "click", target: { kind: "selector", selector: "#low" } });
    assert.deepEqual([receipt.errorCode, receipt.dispatch, await evaluate("scrollY>0&&done.length===0")], ["target_covered", "not_started", true], JSON.stringify(receipt).slice(0, 700));

    // Where scrolling to it is the whole step, it was sent.
    await act({ kind: "navigate", url });
    await evaluate("document.body.insertAdjacentHTML('beforeend','<button id=low>Low</button>')");
    receipt = await act({ kind: "scroll", target: { kind: "selector", selector: "#low" } });
    assert.deepEqual([receipt.reason, receipt.dispatch, await evaluate("scrollY>0")], ["completed", "acknowledged", true], JSON.stringify(receipt).slice(0, 700));

    // The control became another: asking says so, as the click would.
    point = await picture("#publish");
    await evaluate("$('publish').textContent='Delete store'");
    seen = await ask(point);
    assert.deepEqual([seen.state, seen.errorCode], ["unavailable", "stale_target"]);

    // Inside an embedded frame.
    point = await picture("#frame"); point.x -= 100; point.y -= 15;
    seen = await ask(point);
    assert.deepEqual([seen.hit.role, seen.hit.name], ["button", "Pay"], JSON.stringify(seen).slice(0, 500));
    receipt = await press(point, seen.geometry.scope.ref);
    assert.deepEqual([receipt.reason, await evaluate("frames[0].hits")], ["completed", 1]);

    // A worker need not say the mode, and what does not go together is explained.
    assert.equal((await call("browser.observe", { sessionId, point: await picture("#publish") })).observation.hit.name, "Publish");
    assert.match(JSON.stringify(await call("browser.observe", { sessionId, mode: "records", point })), /point goes with mode geometry/u);
  } finally {
    await host.close();
    fixture.closeAllConnections(); await new Promise(resolve => fixture.close(resolve));
    root.remove();
  }
});
