import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";

import { temporaryRoot } from "../../scripts/prototypes/support.mjs";
import { discoverBrowserExecutable } from "../../apps/mcp-server/src/browser-runtime/browser-discovery.ts";
import { createNewtonIdentity, openProfileStore } from "../../apps/mcp-server/src/browser-runtime/profile-store.ts";
import { ownedEngineConnection } from "../../apps/mcp-server/src/browser-runtime/engine-host.ts";
import { PageExecutor } from "../../packages/driver/src/page-executor.ts";
import { SessionEngine } from "../../packages/driver/src/session-engine.ts";

// Pictures of a page whose embedded frames keep changing. The tests change them at a given moment of the capture, not by
// the clock, so a slow machine sees the same as a fast one.
const PAGE = `<!doctype html><title>Ads</title><style>html{scrollbar-width:none}</style><h1>Offers</h1><script>
let turns=0,clock;const ad=html=>new Promise(done=>{turns++;const next=document.createElement('iframe');next.srcdoc=html;next.onload=()=>done();document.body.append(next)});
const drop=()=>document.querySelectorAll('iframe').forEach(old=>old.remove());
const again=()=>{drop();return ad('ad')};const run=()=>{clock=setInterval(again,100)};const stop=()=>clearInterval(clock)</script>`;
const PASSWORD = "<input type=password value=secret>";

/** `during(count)` runs in the page before the count-th picture is asked for, `after(count)` once it is taken, `asked` when
 * the page is first searched for passwords. */
async function picture(t, { begin = "again()", during = () => undefined, after = () => undefined, asked }) {
  const browser = discoverBrowserExecutable({ family: "chrome", env: process.env });
  if (!browser) { t.skip("Chrome is unavailable"); return; }
  const root = temporaryRoot("changing-frames");
  const server = http.createServer((_request, response) => { response.setHeader("content-type", "text/html"); response.end(PAGE); });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const store = openProfileStore(`${root.root}/identities`);
  let executor;
  try {
    executor = new PageExecutor(await ownedEngineConnection({ executablePath: browser.path, browserFamily: "chrome", profileStore: store, identityId: createNewtonIdentity(store, { browserFamily: "chrome" }).id, ephemeralIdentity: true }));
    await executor.start(`http://127.0.0.1:${server.address().port}/`, { timeoutMs: 15_000 });
    const engine = new SessionEngine("changing-frames", executor), page = executor.directory.binding(executor.bindPage(), 1), send = executor.send.bind(executor);
    const evaluate = async expression => (await send(page, "Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result.value;
    await evaluate(begin);
    let shots = 0, firstAt;
    executor.send = async (binding, method, params) => {
      if (method !== "Page.captureScreenshot") return send(binding, method, params);
      const count = ++shots;
      firstAt ??= await evaluate("turns");
      if (during(count)) await evaluate(during(count));
      const shot = await send(binding, method, params);
      if (after(count)) await evaluate(after(count));
      return shot;
    };
    if (asked) {
      const wire = executor.connection.wire, ask = wire.send.bind(wire);
      wire.send = async (method, ...rest) => { if (method === "DOM.performSearch" && asked) { const change = asked; asked = undefined; await evaluate(change); } return ask(method, ...rest); };
    }
    const before = await evaluate("turns"), view = await engine.screenshot({ timeoutMs: 12_000 });
    return { view, shots, waited: firstAt - before, turns: await evaluate("turns") - before };
  } finally { await executor?.close(); server.closeAllConnections(); server.close(); root.remove(); }
}

test("a picture is asked for at once, not after a quiet moment the page may never have", { timeout: 60_000 }, async t => {
  const seen = await picture(t, { begin: "run()", during: () => "stop()" });
  if (!seen) return;
  assert.equal(seen.view.state, "available", JSON.stringify(seen.view));
  assert.ok(seen.waited < 40, `the page replaced its ad ${seen.waited} times first`);
});

test("a picture that lost to a changing frame is tried again although the frames go on changing", { timeout: 60_000 }, async t => {
  const seen = await picture(t, { begin: "run()", during: count => count < 3 ? "again()" : "stop()" });
  if (!seen) return;
  assert.equal(seen.view.state, "available", JSON.stringify(seen.view));
  assert.ok(seen.shots >= 3, `${seen.shots} pictures, ${seen.turns} ads`);
  assert.ok(seen.turns < 80, `the page replaced its ad ${seen.turns} times meanwhile`);
});

test("a frame that came during the picture is masked, and one that came and went makes it be taken again", { timeout: 60_000 }, async t => {
  const stays = await picture(t, { during: count => count === 1 ? `ad(${JSON.stringify(PASSWORD)})` : undefined });
  if (!stays) return;
  assert.equal(stays.view.provenance?.maskDisposition, "mask_applied", JSON.stringify({ ...stays.view, imageData: undefined }));
  assert.equal(stays.shots, 2);
  const left = await picture(t, { during: count => count === 1 ? `ad(${JSON.stringify(PASSWORD)})` : undefined, after: count => count === 1 ? "[...document.querySelectorAll('iframe')].at(-1).remove()" : undefined });
  assert.equal(left.view.state, "available");
  assert.equal(left.shots, 2, "the picture that showed the field is not the one given");
});

test("a frame that leaves while the page is searched for passwords costs another try, not the picture", { timeout: 60_000 }, async t => {
  const seen = await picture(t, { asked: "drop()" });
  if (!seen) return;
  assert.equal(seen.view.state, "available", JSON.stringify(seen.view));
});
