import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";

import { temporaryRoot } from "../../scripts/prototypes/support.mjs";
import { discoverBrowserExecutable } from "../../apps/mcp-server/src/browser-runtime/browser-discovery.ts";
import { createNewtonIdentity, openProfileStore } from "../../apps/mcp-server/src/browser-runtime/profile-store.ts";
import { ownedEngineConnection } from "../../apps/mcp-server/src/browser-runtime/engine-host.ts";
import { normalizeToolArguments } from "../../apps/mcp-server/src/argument-normalization.ts";
import { parseEngineCommand } from "../../packages/core/src/command-contract.ts";
import { PageExecutor } from "../../packages/driver/src/page-executor.ts";
import { SessionEngine } from "../../packages/driver/src/session-engine.ts";

// Commands as agents wrote them and had them refused, run against a page.
const PAGE = `<!doctype html><title>Plain</title><style>body{margin:0}#grid{width:300px;height:100px;background:#cde}</style>
<div id="grid" onclick="window.single=(window.single||0)+1" ondblclick="window.double=(window.double||0)+1">Cell</div>
<p>Details</p><button onclick="document.title='Details open'">Details</button><a href="#more">More details</a>
<button onclick="window.saved=1">Save</button><button>Save as copy</button><button>Twice</button><a href="#t">Twice</a>
<label>Email <input id="email" type="email"></label><select><option>Small</option><option>Large</option></select>
<div style="height:3000px"></div><button id="far">Far away</button>`;
// Longer than one protocol reply holds when every accessibility node is asked for.
const LONG = `<!doctype html><title>Long</title><button onclick="document.title='Found'">Open report</button>${Array.from({ length: 14000 }, (_, i) => `<p>Paragraph ${i} with <i>some</i> words</p>`).join("")}`;
// One control of each kind, asked for by a part of its name; ?custom adds roles only the accessibility tree knows.
const KINDS = `<!doctype html><title>Kinds</title><button data-kind="press it">Press it now</button><a href="#x" data-kind="follow">Follow me</a>
<input data-kind="plain te" aria-label="Plain text"><input type="search" data-kind="look u" aria-label="Look up"><input list="l" data-kind="pick or" aria-label="Pick or type"><datalist id="l"></datalist>
<textarea data-kind="long te" aria-label="Long text"></textarea><div contenteditable role="textbox" data-kind="rich" aria-label="Rich text">x</div>
<input type="checkbox" data-kind="agr" aria-label="Agree"><input type="checkbox" switch data-kind="lights" aria-label="Lights on"><input type="radio" data-kind="red" aria-label="Red one"><input type="range" data-kind="volu" aria-label="Volume"><input type="number" data-kind="how ma" aria-label="How many">
<input type="file" data-kind="your fi" aria-label="Your file"><input type="submit" value="Send off" data-kind="send"><select data-kind="siz" aria-label="Size"><option>Small</option></select>
<details><summary data-kind="more in">More inside</summary>x</details><div role="menuitem" tabindex="0" data-kind="cop">Copy</div><div role="TAB" tabindex="0" data-kind="first t">First tab</div>
<div role="switch" aria-checked="false" tabindex="0" data-kind="alar">Alarms</div><div id="open"></div>
<script>document.querySelector('#open').attachShadow({mode:'open'}).innerHTML='<div role="tree"><div role="treeitem" tabindex="0">Branch one</div></div>';
if(location.search==='?custom'){customElements.define('x-scripted',class extends HTMLElement{constructor(){super();const i=this.attachInternals();i.role='button';i.ariaLabel='Scripted button';}});
customElements.define('x-closed',class extends HTMLElement{constructor(){super();this.attachShadow({mode:'closed'}).innerHTML='<button>Closed button</button>';}});
document.body.append(document.createElement('x-scripted'),document.createElement('x-closed'));document.querySelector('x-scripted').style.cssText='display:inline-block;width:50px;height:20px';}</script>`;

test("commands the way agents write them run", { timeout: 60_000 }, async t => {
  const browser = discoverBrowserExecutable({ family: "chrome", env: process.env });
  if (!browser) { t.skip("Chrome is unavailable"); return; }
  const root = temporaryRoot("plain-commands");
  const store = openProfileStore(`${root.root}/identities`);
  const fixture = http.createServer((request, response) => { response.setHeader("content-type", "text/html; charset=utf-8"); response.end(request.url === "/long" ? LONG : request.url.startsWith("/kinds") ? KINDS : PAGE); });
  await new Promise(resolve => fixture.listen(0, "127.0.0.1", resolve));
  const owned = await ownedEngineConnection({ executablePath: browser.path, browserFamily: "chrome", profileStore: store, identityId: createNewtonIdentity(store, { browserFamily: "chrome" }).id, ephemeralIdentity: true, downloadDirectory: `${root.root}/downloads` });
  const executor = new PageExecutor(owned);
  try {
    await executor.start(`http://127.0.0.1:${fixture.address().port}/`, { timeoutMs: 15_000 });
    const engine = new SessionEngine("plain", executor);
    const normalizeAndParse = action => parseEngineCommand(normalizeToolArguments("browser.act", { sessionId: "s", command: { commandId: 1, action } }).args.command);
    const send = action => engine.submit(normalizeToolArguments("browser.act", { sessionId: "s", command: { commandId: engine.nextCommandId, action, observe: "none" } }).args.command);
    const done = async action => { const receipt = await send(action); assert.equal(receipt.reason, "completed", JSON.stringify([action, receipt])); return receipt; };
    const evaluate = async expression => (await executor.send(executor.directory.binding(executor.bindPage(), 1), "Runtime.evaluate", { expression, returnByValue: true })).result.value;

    // A control by its text: the paragraph and the longer link with the same word are not it.
    await done(JSON.stringify({ type: "click", target: { text: "Details" } }));
    assert.equal(await evaluate("document.title"), "Details open");
    await done({ kind: "click", target: { kind: "text", text: "save" } });
    assert.equal(await evaluate("window.saved"), 1);
    const twice = await send({ kind: "click", target: { text: "Twice" } });
    assert.equal(twice.errorCode, "ambiguous", JSON.stringify(twice));
    const none = await send({ kind: "click", target: { text: "Cell" } });
    assert.equal(none.errorCode, "not_found", JSON.stringify(none));
    // The only element with a role, named or not.
    await done({ kind: "select", target: { role: "combobox", name: "", exact: true }, values: ["Large"] });
    assert.equal(await evaluate("document.querySelector('select').value"), "Large");

    // Typing goes to the focused field.
    await done({ kind: "sequence", steps: [{ kind: "click", target: { text: "Email" } }, { kind: "type", text: "a@b.co" }] });
    assert.equal(await evaluate("document.querySelector('#email').value"), "a@b.co");

    // Calls of other browser tools do on the page what they say: a chord selects and is not typed, a form value chooses an option.
    const whole = process.platform === "darwin" ? "cmd+a" : "ctrl+a";
    await done({ kind: "browser_batch", actions: [{ name: "computer", input: { action: "left_click", selector: "#email" } }, { name: "computer", input: { action: "key", text: whole } }, { name: "computer", input: { action: "type", text: "b@c.co" } }, { name: "computer", input: { action: "key", text: "BackSpace BackSpace" } }] });
    assert.equal(await evaluate("document.querySelector('#email').value"), "b@c.");
    await done({ kind: "browser_fill_form", fields: [{ name: "Email", type: "textbox", selector: "#email", value: "d@e.co" }, { name: "Size", type: "combobox", selector: "select", value: "Small" }] });
    assert.deepEqual(await evaluate("[document.querySelector('#email').value, document.querySelector('select').value]"), ["d@e.co", "Small"]);
    await done({ kind: "form_input", selector: "select", value: "Large" });
    assert.equal(await evaluate("document.querySelector('select').value"), "Large");
    await evaluate("window.saved=0,document.querySelectorAll('button')[2].remove()");
    await done({ kind: "click", target: { kind: "selector", selector: "button:has-text('Save')" } });
    assert.equal(await evaluate("window.saved"), 1);

    await done({ kind: "wait_for", text: "More details", state: "visible", timeoutMs: 3000 });
    const from = performance.now();
    await done({ kind: "wait", ms: 400 });
    assert.ok(performance.now() - from >= 395, "the pause lasted");

    // A point still names the screenshot it was read from: a guess at which one could press something else.
    assert.throws(() => normalizeAndParse({ kind: "click", x: 50, y: 50 }), /invalid_arguments/);
    const pictured = await engine.submit({ commandId: engine.nextCommandId, action: { kind: "wait_for", text: "Cell" }, observe: "screenshot" });
    assert.equal(pictured.reason, "completed", JSON.stringify(pictured).slice(0, 400));
    await evaluate("window.single=window.double=0");
    const captureId = /"captureId":"([^"]+)"/.exec(JSON.stringify(pictured))?.[1];
    assert.ok(captureId);
    await done({ kind: "double_click", captureId, x: 50, y: 50 });
    assert.deepEqual(await evaluate("[window.single,window.double]"), [2, 1]);

    await done({ kind: "scroll_into_view", target: { text: "Far away" } });
    assert.equal(await evaluate("(()=>{const r=document.querySelector('#far').getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight})()"), true);
    const moved = await send({ kind: "click", at: { captureId, x: 50, y: 50 } });
    assert.equal(moved.reason, "completed", JSON.stringify(moved).slice(0, 400));
    assert.equal(await evaluate("window.single"), 3, "the page scrolled since that screenshot, and the point went with its control");

    // Every kind of control is found by part of its text, whatever the page builds it from.
    await done({ kind: "navigate", url: `http://127.0.0.1:${fixture.address().port}/kinds` });
    const kinds = await evaluate("document.querySelectorAll('[data-kind]').length");
    for (let kind = 0; kind < kinds; kind++) {
      const text = await evaluate(`document.querySelectorAll('[data-kind]')[${kind}].dataset.kind`);
      await done({ kind: "scroll_into_view", target: { text } });
    }
    await done({ kind: "scroll_into_view", target: { text: "branch" } });
    await done({ kind: "navigate", url: `http://127.0.0.1:${fixture.address().port}/kinds?custom` });
    for (const text of ["scripted", "closed", "branch"]) await done({ kind: "scroll_into_view", target: { text } });

    for (const text of ["Open report", "open REPORT", "report"]) {
      await done({ kind: "navigate", url: `http://127.0.0.1:${fixture.address().port}/long` });
      await done({ kind: "click", target: { text } });
      assert.equal(await evaluate("document.title"), "Found", text);
    }
  } finally {
    await executor.close().catch(() => undefined);
    fixture.close(); fixture.closeAllConnections(); root.remove();
  }
});
