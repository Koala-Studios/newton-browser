import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";

import { temporaryRoot } from "../../scripts/prototypes/support.mjs";
import { discoverBrowserExecutable } from "../../apps/mcp-server/src/browser-runtime/browser-discovery.ts";
import { createNewtonIdentity, openProfileStore } from "../../apps/mcp-server/src/browser-runtime/profile-store.ts";
import { ownedEngineConnection } from "../../apps/mcp-server/src/browser-runtime/engine-host.ts";
import { PageExecutor } from "../../packages/driver/src/page-executor.ts";
import { SessionEngine } from "../../packages/driver/src/session-engine.ts";

const TRACKED = `onclick="const f=document.createElement('iframe');f.hidden=true;f.src='/pixel?'+Math.random();document.body.append(f);WAIT"`;
const PAGE = `<!doctype html><title>Shop</title><nav style="text-transform:lowercase"><a href="/next" ${TRACKED}>Women</a> <a href="/next">Men</a></nav>
  <button>SALE</button><button>Sale</button> <button ${TRACKED.replace("WAIT", "document.title='tracked'")}>Track</button><script>document.body.innerHTML=document.body.innerHTML.replace('WAIT','')</script>`;

// Dec 29, two shops: "women", as the page's text has it, was refused for a link named "Women"; and a click that opened a page
// was told as one in a frame, the tracker's that came just before it, whose loading then held up the next page.
test("a name in other capitals finds its control, and a click's own page is told, not the tracker's beside it", { timeout: 60_000 }, async t => {
  const browser = discoverBrowserExecutable({ family: "chrome", env: process.env });
  if (!browser) { t.skip("Chrome is unavailable"); return; }
  const root = temporaryRoot("shop-clicks"), store = openProfileStore(`${root.root}/identities`);
  const server = http.createServer((request, response) => { response.setHeader("content-type", "text/html; charset=utf-8"); response.end(request.url === "/" ? PAGE : "<title>Next</title><p>Next</p>"); });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const executor = new PageExecutor(await ownedEngineConnection({ executablePath: browser.path, browserFamily: "chrome", profileStore: store, identityId: createNewtonIdentity(store, { browserFamily: "chrome" }).id, ephemeralIdentity: true }));
  t.after(async () => { await executor.close(); server.closeAllConnections(); server.close(); root.remove(); });
  await executor.start(url, { timeoutMs: 15_000 });
  const engine = new SessionEngine("shop-clicks", executor);
  const act = action => engine.submit({ commandId: engine.nextCommandId, action, timeoutMs: 8_000, maxBytes: 8192, observe: "none" });
  const click = (role, name) => act({ kind: "click", target: { kind: "semantic", role, name, exact: true } });
  for (let round = 0; round < 5; round++) {
    const from = performance.now(), led = await click("link", round % 2 ? "women" : "Women");
    assert.equal(led.reason, "completed", JSON.stringify(led));
    assert.deepEqual(led.steps[0].navigation, { state: "started", url: `${url}next` });
    await act({ kind: "back" });
    if (round) assert.ok(performance.now() - from < 1_200, "a frame of the page that was left holds up nothing on this one");
  }
  assert.equal((await click("button", "Track")).steps[0].navigation, undefined, "a tracker alone leads nowhere");
  assert.equal((await click("button", "Sale")).reason, "completed", "the name as written comes first");
  assert.match(JSON.stringify(await click("button", "sale")), /ambiguous/u, "two that differ in capitals only are not chosen between");
  assert.match(JSON.stringify(await click("link", "wome")), /not_found/u, "part of a name is still not the name");
});
