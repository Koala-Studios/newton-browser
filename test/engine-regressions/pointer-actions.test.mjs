import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { temporaryRoot } from "../../scripts/prototypes/support.mjs";
import { discoverBrowserExecutable } from "../../apps/mcp-server/src/browser-runtime/browser-discovery.ts";
import { createNewtonIdentity, openProfileStore } from "../../apps/mcp-server/src/browser-runtime/profile-store.ts";
import { ownedEngineConnection } from "../../apps/mcp-server/src/browser-runtime/engine-host.ts";
import { PageExecutor } from "../../packages/driver/src/page-executor.ts";
import { SessionEngine } from "../../packages/driver/src/session-engine.ts";

const PAGE = `<!doctype html><style>html{scrollbar-width:none}body{margin:0}</style>
<button style="position:absolute;left:0;top:0;width:100px;height:40px">Pick</button><div id="pad" style="position:absolute;left:0;top:100px;width:300px;height:200px;background:#eee"></div>
<a href="/second" target="_blank" style="position:absolute;left:0;top:50px">Open</a><output aria-label="Log" style="position:absolute;top:320px">none</output>
<script>const log=text=>{document.querySelector('output').textContent=text};
for(const type of ['click','contextmenu'])document.querySelector('button').addEventListener(type,event=>{event.preventDefault();log([event.type,event.button,event.shiftKey&&'shift',event.ctrlKey&&'control',event.metaKey&&'meta'].filter(part=>part!==false).join(' '))});
let drawn;pad.onmousedown=event=>{drawn=[[event.clientX,event.clientY]]};pad.onmousemove=event=>{if(drawn&&event.buttons===1)drawn.push([event.clientX,event.clientY])};
onmouseup=event=>{if(drawn){const corner=drawn.some(([x,y])=>x===200&&y===120);log('drew from '+drawn[0]+' to '+[event.clientX,event.clientY]+(corner?' past the corner':''));drawn=undefined}};</script>`;

test("keys held and the right button at an element or a point, a drag along points, and closing one page of a session", async t => {
  const browser = discoverBrowserExecutable({ family: "chrome", env: process.env });
  if (!browser) { t.skip("Chrome is unavailable"); return; }
  const root = temporaryRoot("pointer-actions"), server = http.createServer((request, response) => { response.setHeader("content-type", "text/html; charset=utf-8"); response.end(request.url === "/second" ? "<title>Second</title>" : PAGE); });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const store = openProfileStore(`${root.root}/identities`);
  const owned = await ownedEngineConnection({ executablePath: browser.path, browserFamily: "chrome", profileStore: store, identityId: createNewtonIdentity(store, { browserFamily: "chrome" }).id, ephemeralIdentity: true });
  const executor = new PageExecutor(owned);
  try {
    await executor.start(`http://127.0.0.1:${server.address().port}/`, { timeoutMs: 15_000 });
    const engine = new SessionEngine("pointer-actions", executor);
    const act = async (action, extra = {}) => engine.submit({ commandId: engine.nextCommandId, action, timeoutMs: 8_000, maxBytes: 8192, observe: "none", ...extra });
    const logged = async action => { const result = await act(action); assert.equal(result.reason, "completed", JSON.stringify(result)); const text = JSON.stringify(await engine.observe({ mode: "document", maxBytes: 8192 })); return /((?:click|contextmenu|drew|none)[a-z0-9, ]*?) *"/u.exec(text)?.[1]; };
    const button = { kind: "semantic", role: "button", name: "Pick" };
    assert.equal(await logged({ kind: "click", target: button, modifiers: ["Shift", "Control"] }), process.platform === "darwin" ? "contextmenu 0 shift control" : "click 0 shift control");
    assert.equal(await logged({ kind: "click", target: button }), "click 0", "nothing stays held");
    const { captureId } = (await engine.screenshot({})).provenance, at = { captureId, x: 50, y: 20 };
    assert.equal(await logged({ kind: "click_at", ...at, button: "right" }), "contextmenu 2");
    assert.equal(await logged({ kind: "click_at", ...at, modifiers: ["Meta"] }), "click 0 meta");
    assert.equal(await logged({ kind: "drag", captureId, path: [{ x: 20, y: 120 }, { x: 200, y: 120 }, { x: 200, y: 250 }] }), "drew from 20,120 to 200,250 past the corner");

    const first = (await executor.pages())[0].pageId;
    assert.equal((await act({ kind: "click", target: { kind: "selector", selector: "a" } })).reason, "completed");
    let pages; for (const until = Date.now() + 5_000; (pages = await executor.pages()).length < 2 && Date.now() < until;) await new Promise(resolve => setTimeout(resolve, 50));
    const second = pages.find(page => page.pageId !== first).pageId;
    const refused = await act({ kind: "close_page" }, { pageId: first });
    assert.deepEqual([refused.reason, refused.errorCode], ["rejected", "invalid_arguments"]);
    const closed = await act({ kind: "close_page" }, { pageId: second, observe: "local" });
    assert.deepEqual([closed.reason, closed.postcondition.state, closed.observation.page?.pageId], ["completed", "met", first], JSON.stringify(closed));
    assert.deepEqual((await executor.pages()).map(page => page.pageId), [first]);
    await engine.stop();
  } finally { await executor.close().catch(() => undefined); server.closeAllConnections(); server.close(); root.remove(); }
});
