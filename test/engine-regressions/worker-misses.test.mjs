import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import test, { after, before } from "node:test";

import { temporaryRoot } from "../../scripts/prototypes/support.mjs";
import { discoverBrowserExecutable } from "../../apps/mcp-server/src/browser-runtime/browser-discovery.ts";
import { createNewtonIdentity, openProfileStore } from "../../apps/mcp-server/src/browser-runtime/profile-store.ts";
import { ownedEngineConnection } from "../../apps/mcp-server/src/browser-runtime/engine-host.ts";
import { PageExecutor } from "../../packages/driver/src/page-executor.ts";
import { SessionEngine } from "../../packages/driver/src/session-engine.ts";

// Calls a person would have got right that came back refused or failed on live pages (Dec 24).
const PAGES = {
  uploads: `<input type="file" id="replaced"><input type="file" id="emptied"><script>
    const took = (what, input) => { document.title = what + " " + [...input.files].map(file => file.name).join(", "); };
    replaced.oninput = () => { took("replaced", replaced); replaced.replaceWith(replaced.cloneNode()); };
    emptied.onchange = () => { took("emptied", emptied); emptied.value = ""; };
  </script>`,
  move: `<style>button{position:absolute;left:100px;top:100px;width:200px;height:80px}</style><button>First</button>`,
  drawn: `<style>.box{position:relative;width:200px;height:40px;margin:20px}.box input{position:absolute;left:10px;top:10px;opacity:0;z-index:-1}.art{position:absolute;inset:0;background:#cde}
      .veil{position:absolute;left:0;top:0;width:200px;height:40px;background:#fdd}</style>
    <fieldset>
    <div class="box"><input type="radio" name="size" id="labelled" aria-label="Phone"><label for="labelled" class="art">Phone</label></div>
    <div class="box" onclick="document.getElementById('own').click()"><input type="radio" name="size" id="own" aria-label="Tablet" onclick="event.stopPropagation()"><div class="art">Tablet</div></div>
    <div class="box"><input type="checkbox" id="veiled" aria-label="Terms" style="opacity:1;z-index:0"><div class="veil">Please wait</div></div>
    <div class="box"><input type="checkbox" id="linked" aria-label="Rules"><label for="linked" class="art"><a href="#rules" style="position:absolute;inset:0">Read the rules</a></label></div></fieldset>`,
  names: `<a href="#one">Review 2 waiting on you</a><a href="#two">Review</a><br>
    <div style="display:none"><button class="add">Add to cart</button></div><button class="add" onclick="document.title='added'">Add to cart</button><br>
    <div role="button" tabindex="0" style="display:inline-block" onclick="document.title+=' outer'"><button onclick="document.title='inner'">Settings</button></div>
    <button onclick="document.title='first save'">Save</button><div style="height:3000px"></div><button onclick="document.title='second save'">Save</button>`,
};
let root, fixture, owned, executor, engine;
const browser = discoverBrowserExecutable({ family: "chrome", env: process.env });
const options = { skip: browser ? false : "Chrome is unavailable" };
before(async () => {
  if (!browser) return;
  root = temporaryRoot("worker-misses");
  const store = openProfileStore(`${root.root}/identities`), identity = createNewtonIdentity(store, { browserFamily: "chrome" });
  fs.writeFileSync(`${root.root}/photo.png`, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  fixture = http.createServer((request, response) => { response.setHeader("content-type", "text/html; charset=utf-8"); response.end(`<!doctype html><title>Ready</title>${PAGES[request.url.slice(1)] ?? ""}`); });
  await new Promise(resolve => fixture.listen(0, "127.0.0.1", resolve));
  owned = await ownedEngineConnection({ executablePath: browser.path, browserFamily: "chrome", profileStore: store, identityId: identity.id, ephemeralIdentity: true });
  executor = new PageExecutor(owned);
  await executor.start(`http://127.0.0.1:${fixture.address().port}/`, { timeoutMs: 15_000 });
  engine = new SessionEngine("worker-misses", executor);
});
after(async () => { await executor?.close(); fixture?.close(); root?.remove(); });
const act = (action, observe = "none") => engine.submit({ commandId: engine.nextCommandId, action, timeoutMs: 10_000, maxBytes: 16384, observe });
const open = async page => { const receipt = await act({ kind: "navigate", url: `http://127.0.0.1:${fixture.address().port}/${page}` }); assert.equal(receipt.reason, "completed", JSON.stringify(receipt)); };
const read = async expression => (await executor.send(executor.directory.binding(executor.bindPage(), 1), "Runtime.evaluate", { expression, returnByValue: true })).result.value;
const semantic = (role, name, exact = true) => ({ kind: "semantic", role, name, exact });

test("a page that takes the files and then replaces or empties their field: no failure, and the receipt says so", options, async () => {
  await open("uploads");
  for (const [what, state] of [["replaced", "met"], ["emptied", "not_met"]]) {
    const receipt = await act({ kind: "set_files", target: { kind: "selector", selector: `#${what}` }, files: [`${root.root}/photo.png`] });
    assert.deepEqual([receipt.errorCode, receipt.postcondition, receipt.steps[0].filesGiven], [undefined, { state, kind: "files" }, { field: what }], JSON.stringify(receipt));
    assert.equal(await read("document.title"), `${what} photo.png`);
  }
});

test("a pointer move goes to its point after the control there was replaced; a click there is still refused", options, async () => {
  await open("move");
  const { captureId } = (await engine.screenshot()).provenance;
  await read(`document.querySelector("button").outerHTML = "<button onmousemove='document.title=event.clientX'>Second, quite another</button>"`);
  const clicked = await act({ kind: "click_at", captureId, x: 150, y: 140 });
  assert.equal(clicked.errorCode, "stale_target", JSON.stringify(clicked));
  const moved = await act({ kind: "move", captureId, x: 150, y: 140 });
  assert.equal(moved.reason, "completed", JSON.stringify(moved));
  assert.equal(await read("document.title"), "150");
});

test("a hidden checkbox or radio is pressed through what the page draws for it, not through a veil or a link", options, async () => {
  await open("drawn");
  for (const [name, id] of [["Phone", "labelled"], ["Tablet", "own"]]) {
    const receipt = await act({ kind: "click", target: semantic("radio", name) });
    assert.equal(receipt.reason, "completed", JSON.stringify(receipt));
    assert.equal(await read(`document.getElementById("${id}").checked`), true, name);
  }
  for (const name of ["Terms", "Rules"]) {
    const receipt = await act({ kind: "click", target: semantic("checkbox", name) });
    assert.equal(receipt.errorCode, "target_covered", `${name}: ${JSON.stringify(receipt)}`);
  }
});

test("of several matches, the exact name, the only one shown or the one inside the other is acted on", options, async () => {
  await open("names");
  const part = await act({ kind: "click", target: semantic("link", "review", false) });
  assert.equal(part.reason, "completed", JSON.stringify(part));
  assert.equal(await read("location.hash"), "#two");
  const shown = await act({ kind: "click", target: { kind: "selector", selector: ".add" } });
  assert.equal(shown.reason, "completed", JSON.stringify(shown));
  assert.equal(await read("document.title"), "added");
  const nested = await act({ kind: "click", target: semantic("control", "Settings") });
  assert.equal(nested.reason, "completed", JSON.stringify(nested));
  assert.equal(await read("document.title"), "inner outer");
});

test("matches that are really alike are refused with a ref and a place for each, usable at once", options, async () => {
  await open("names");
  const refused = await act({ kind: "click", target: semantic("button", "Save") });
  assert.equal(refused.errorCode, "ambiguous", JSON.stringify(refused));
  assert.equal(await read("document.title"), "Ready");
  const refs = [...refused.detail.matchAll(/\b(e\d+) "Save" at \d+,\d+/gu)].map(match => match[1]);
  assert.equal(refs.length, 2, refused.detail);
  assert.match(refused.detail, /outside the window/u);
  const second = await act({ kind: "click", target: { kind: "ref", ref: refs[1] } });
  assert.equal(second.reason, "completed", JSON.stringify(second));
  assert.equal(await read("document.title"), "second save");
});
