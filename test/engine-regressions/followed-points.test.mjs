import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";

import { remoteFrame, temporaryRoot } from "../../scripts/prototypes/support.mjs";
import { discoverBrowserExecutable } from "../../apps/mcp-server/src/browser-runtime/browser-discovery.ts";
import { createNewtonIdentity, openProfileStore } from "../../apps/mcp-server/src/browser-runtime/profile-store.ts";
import { ownedEngineConnection } from "../../apps/mcp-server/src/browser-runtime/engine-host.ts";
import { PageExecutor } from "../../packages/driver/src/page-executor.ts";
import { SessionEngine } from "../../packages/driver/src/session-engine.ts";

// A point read from a screenshot was compared with the page pixel by pixel, so a banner above a button, a spinner beside
// it, a resize or a rebuild refused the click (590 of about 4,100 point clicks in one month of real sessions).
const PAGE = `<!doctype html><meta charset="utf-8"><title>Points</title><style>body{margin:0;font:16px sans-serif}button{font:inherit}</style>
<div id="top"></div>
<button id="save" style="margin:20px;width:160px;height:40px" onclick="log('save')">Save</button><span id="spin">.</span>
<div id="cards">${["Alpha", "Beta", "Gamma"].map(name => `<div class="card" style="height:40px"><b>${name}</b> <button onclick="log('edit '+this.parentElement.querySelector('b').textContent)">Edit</button></div>`).join("")}</div>
<div id="fake" style="cursor:pointer;width:200px;height:30px" onclick="log('fake')"><div>Open details</div></div>
<label><input type="checkbox" id="box" onclick="log('box')"> Agree</label>
<canvas id="c" width="200" height="60" style="display:block" onclick="log('canvas '+event.offsetX+','+event.offsetY)"></canvas>
<div id="frames"></div><div style="height:2000px"></div>
<script>window.done=[];const log=what=>window.done.push(what);const $=id=>document.getElementById(id);
const x=$('c').getContext('2d');x.fillStyle='#39c';x.fillRect(0,0,200,60);
const banner=h=>{$('top').style.height=h+'px';$('top').style.background='#fd0'};</script>`;
const INNER = `<!doctype html><title>Inner</title><style>body{margin:0}</style><div id="t"></div><button style="margin:10px;width:120px;height:40px" onclick="window.hits=(window.hits||0)+1">Pay</button>`;

test("a point clicks the control the screenshot showed there, wherever the page has it now", { timeout: 120_000 }, async t => {
  const browser = discoverBrowserExecutable({ family: "chrome", env: process.env });
  if (!browser) { t.skip("Chrome is unavailable"); return; }
  const root = temporaryRoot("followed-points");
  const store = openProfileStore(`${root.root}/identities`);
  const identity = createNewtonIdentity(store, { browserFamily: "chrome" });
  const fixture = http.createServer((request, response) => {
    response.setHeader("content-type", "text/html; charset=utf-8");
    response.end(request.url.startsWith("/inner") ? INNER : PAGE);
  });
  await new Promise(resolve => fixture.listen(0, "::", resolve));
  const { port } = fixture.address(), url = `http://127.0.0.1:${port}/`;
  const executor = new PageExecutor(await ownedEngineConnection({ executablePath: browser.path, browserFamily: "chrome", profileStore: store, identityId: identity.id, ephemeralIdentity: true }));
  try {
    await executor.start(url, { timeoutMs: 15_000 });
    const engine = new SessionEngine("followed-points", executor);
    const act = (action, options = {}) => engine.submit({ commandId: engine.nextCommandId, action, timeoutMs: 12_000, maxBytes: 8192, observe: "none", ...options });
    const evaluate = async expression => (await executor.send(executor.directory.binding(executor.bindPage(), 1), "Runtime.evaluate", { expression, returnByValue: true })).result.value;
    const center = selector => evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()`);
    /** A fresh page, its picture, the point of a control on it, then a change before the click. */
    const after = async (selector, change, { before = "0", ...options } = {}) => {
      assert.equal((await act({ kind: "navigate", url })).reason, "completed");
      await evaluate(before);
      const shot = await engine.screenshot({ options });
      assert.equal(shot.state, "available", JSON.stringify(shot).slice(0, 300));
      const [x, y] = await center(selector), scale = options.scale ?? 1;
      await evaluate(change);
      const receipt = await act({ kind: "click_at", captureId: shot.provenance.captureId, x: x * scale, y: y * scale });
      return { receipt, step: receipt.steps[0], done: await evaluate("window.done") };
    };
    const clicks = async (name, selector, change, expected, options) => {
      const { receipt, step, done } = await after(selector, change, options);
      assert.equal(receipt.reason, "completed", `${name}: ${JSON.stringify(receipt).slice(0, 600)}`);
      assert.deepEqual(done, expected, name);
      return step;
    };
    const refuses = async (name, selector, change, options) => {
      const { receipt, done } = await after(selector, change, options);
      assert.equal(receipt.errorCode, "stale_target", `${name}: ${JSON.stringify(receipt).slice(0, 600)}`);
      assert.deepEqual(done, [], `${name}: nothing was pressed`);
      assert.equal(typeof receipt.observation.imageData, "string", `${name}: the refusal brings the picture of the page now`);
    };

    assert.equal((await clicks("nothing changed", "#save", "0", ["save"])).followed, undefined);
    assert.equal((await clicks("a banner pushed it down", "#save", "banner(130)", ["save"])).followed, true);
    await clicks("something beside it repainted", "#save", "$('spin').textContent='XXXX';$('spin').style.background='red'", ["save"]);
    await clicks("it grew", "#save", "$('save').style.width='300px'", ["save"]);
    await clicks("it was rebuilt", "#save", "$('save').outerHTML=$('save').outerHTML;banner(60)", ["save"]);
    await clicks("the page scrolled past it", "#save", "scrollTo(0,900)", ["save"]);
    await clicks("a scaled picture", "#save", "banner(90)", ["save"], { scale: 0.5 });
    await clicks("it slid there", "#save", "$('save').style.transition='transform .3s';$('save').getBoundingClientRect();$('save').style.transform='translateX(200px)'", ["save"]);
    await clicks("a clickable box that is no button", "#fake", "banner(75)", ["fake"]);
    await clicks("its row moved", ".card:nth-child(2) button", "$('cards').prepend($('cards').children[1])", ["edit Beta"]);
    await clicks("rows were redrawn in another order", ".card:nth-child(2) button", "document.querySelectorAll('.card b').forEach((b,i)=>b.textContent=['Beta','Gamma','Alpha'][i])", ["edit Beta"]);
    await clicks("it moves away when the pointer comes", "#save", "$('save').addEventListener('mouseover',()=>banner(70),{once:true})", ["save"]);

    await clicks("a closed menu lies over it", "#save", "banner(130)", ["save"], { before: "document.body.insertAdjacentHTML('beforeend','<div style=\"position:absolute;top:0;left:0;opacity:0;pointer-events:none\"><button style=\"width:400px;height:200px\" onclick=\"log(1)\">Random</button></div>')" });
    await clicks("it floats over something that can be pressed too", "#save", "banner(130)", ["save"], { before: "document.body.insertAdjacentHTML('beforeend','<main tabindex=-1 style=\"position:absolute;top:0;left:0;width:600px;height:900px\"></main>');$('save').style.position='relative';$('save').style.zIndex=5" });
    const alike = "$('cards').innerHTML='<p>'+'<span><button onclick=\"log(this.dataset.n)\" data-n=N>Logo</button> </span>'.repeat(3).replace(/N/g,(n=>()=>++n)(0))+'</p>'";
    await clicks("one of several that read the same", "#cards span:nth-child(2) button", "banner(130)", ["2"], { before: alike });
    const rows = "$('cards').innerHTML=['Alpha','Beta','Gamma'].map(n=>'<div class=card><b>'+n+'</b> <span><button onclick=\"log(1)\">Edit</button> <button>Delete</button></span></div>').join('')";
    await refuses("rows with the same buttons were rewritten", ".card:nth-child(2) button", "document.querySelectorAll('.card b').forEach((b,i)=>b.textContent=['Beta','Gamma','Alpha'][i])", { before: rows });
    await clicks("it scrolled under a bar at the top", "#save", "document.body.insertAdjacentHTML('beforeend','<header style=\"position:fixed;top:0;left:0;right:0;height:80px;background:#ccc\"></header>');scrollTo(0,250)", ["save"], { before: "banner(260)" });
    await clicks("it slides for most of a second", "#save", "$('save').style.transition='transform .8s linear';$('save').getBoundingClientRect();$('save').style.transform='translateX(300px)'", ["save"]);
    // What pages change on a control because the pointer came: its tooltip, its open menu, its highlight.
    const onHover = change => `$('save').title='Save it';$('save').addEventListener('mouseover',()=>{${change}},{once:true})`;
    await clicks("its tooltip text is taken off on hover", "#save", "banner(130)", ["save"], { before: onHover("$('save').removeAttribute('title')") });
    await clicks("it has only a tooltip, taken off on hover", "#save", "banner(130)", ["save"], { before: `$('save').textContent='';${onHover("$('save').removeAttribute('title')")}` });
    await clicks("its menu opens on hover", "#save", "banner(130)", ["save"], { before: `$('save').setAttribute('aria-expanded','false');${onHover("$('save').setAttribute('aria-expanded','true')")}` });
    await clicks("it is highlighted on hover", "#save", "banner(130)", ["save"], { before: `$('save').setAttribute('aria-selected','false');${onHover("$('save').setAttribute('aria-selected','true')")}` });
    await clicks("its tooltip came back since the picture", "#save", "$('save').title='Save it';banner(130)", ["save"]);
    await refuses("it says something else on hover", "#save", "banner(130)", { before: onHover("$('save').textContent='Delete'") });
    await refuses("it is switched off on hover", "#save", "banner(130)", { before: onHover("$('save').disabled=true") });
    await refuses("the one with its tooltip is gone and another is left", "#save", "$('save').remove();banner(60)", { before: "$('save').textContent='';$('save').title='Edit';$('save').insertAdjacentHTML('afterend','<button title=Delete style=\"width:160px;height:40px\" onclick=\"log(1)\"></button>')" });

    await refuses("it says something else", "#save", "$('save').textContent='Delete'");
    await refuses("it is gone", "#save", "$('save').remove()");
    await refuses("its row is gone", ".card:nth-child(2) button", "document.querySelectorAll('.card')[1].remove()");
    await refuses("someone else checked it", "#box", "$('box').checked=true");
    await refuses("drawn content moved", "#c", "banner(50)");
    assert.equal((await clicks("drawn content in place", "#c", "0", ["canvas 100,30"])).followed, undefined);

    const covered = await after("#save", "banner(40);document.body.insertAdjacentHTML('beforeend','<div role=dialog style=\"position:fixed;inset:0;background:#fff\">Cookies</div>')");
    assert.equal(covered.receipt.errorCode, "target_covered", JSON.stringify(covered.receipt).slice(0, 400));
    assert.match(covered.step.coveredBy, /Cookies/u);
    assert.deepEqual(covered.done, []);
    // A dialog on the picture hides the button: its point is the dialog's, also once the dialog closed.
    await refuses("it was covered then", "#save", "document.querySelector('dialog').remove()", { before: "document.body.insertAdjacentHTML('beforeend','<dialog style=\"width:900px;height:500px;margin:0\">Hello</dialog>');document.querySelector('dialog').showModal()" });

    for (const host of ["127.0.0.1", "localhost"]) {
      assert.equal((await act({ kind: "navigate", url })).reason, "completed");
      await evaluate(`$('frames').innerHTML='<iframe style="border:3px solid;width:300px;height:120px" src="http://${host}:${port}/inner"></iframe>'`);
      const frame = host === "localhost" ? (await remoteFrame(executor))?.frame : await (async () => {
        for (let tries = 0; tries < 100; tries++) {
          const found = executor.directory.frames(executor.bindPage().pageId).find(item => item.frameId !== executor.bindPage().frameId);
          if (found && await evaluate("document.querySelector('iframe').contentDocument?.querySelector('button')!=null")) return found;
          await new Promise(resolve => setTimeout(resolve, 50));
        }
      })();
      assert.ok(frame, `${host}: the frame loaded`);
      const inFrame = async expression => (await executor.send(executor.directory.binding(frame, 1), "Runtime.evaluate", { expression, returnByValue: true, ...(host === "localhost" ? {} : { contextId: await executor.readonlyWorlds.context(executor.directory.binding(frame, 1)) }) })).result.value;
      const shot = await engine.screenshot({});
      const [x, y] = await evaluate("(()=>{const r=document.querySelector('iframe').getBoundingClientRect();return [r.left+3+70,r.top+3+30]})()");
      await evaluate("banner(45)");
      await inFrame("document.getElementById('t').style.height='25px'");
      await evaluate(`${host === "localhost" ? "0" : "document.querySelector('iframe').contentWindow.hits=0"}`);
      const receipt = await act({ kind: "click_at", captureId: shot.provenance.captureId, x, y });
      assert.equal(receipt.reason, "completed", `${host}: ${JSON.stringify(receipt).slice(0, 600)}`);
      assert.equal(receipt.steps[0].hit.name, "Pay", host);
      assert.equal(host === "localhost" ? await inFrame("window.hits") : await evaluate("document.querySelector('iframe').contentWindow.hits"), 1, `${host}: the button in the moved frame was pressed once`);
    }

    // Wheeling presses nothing, so a changed page does not refuse it.
    assert.equal((await act({ kind: "navigate", url })).reason, "completed");
    const shot = await engine.screenshot({});
    await evaluate("banner(30)");
    assert.equal((await act({ kind: "scroll", at: { captureId: shot.provenance.captureId, x: 100, y: 200 }, x: 0, y: 300 })).reason, "completed");
  } finally {
    await executor.close().catch(() => undefined);
    fixture.close(); fixture.closeAllConnections(); root.remove();
  }
});
