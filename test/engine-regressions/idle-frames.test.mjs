import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";

import { temporaryRoot } from "../../scripts/prototypes/support.mjs";
import { discoverBrowserExecutable } from "../../apps/mcp-server/src/browser-runtime/browser-discovery.ts";
import { createNewtonIdentity, openProfileStore } from "../../apps/mcp-server/src/browser-runtime/profile-store.ts";
import { ownedEngineConnection } from "../../apps/mcp-server/src/browser-runtime/engine-host.ts";
import { PageExecutor } from "../../packages/driver/src/page-executor.ts";
import { SessionEngine } from "../../packages/driver/src/session-engine.ts";

// Parts of a page that will never answer, load or rest held up everything else on it, at every call: an embedded frame
// out of view (2.5 s a named action), one that loads only when scrolled to (a picture 10 s), a clock (a settled wait its
// whole time). The page around them is ready at once, so each limit is well under what the wait used to cost.
const BELOW = `<div style="height:4000px"></div>`;
const PAGES = {
  "/undrawn": port => `<button>Save</button>${BELOW}<iframe src="http://localhost:${port}/holder" width="300" height="200"></iframe>`,
  "/holder": () => `<iframe src="/inner"></iframe><iframe src="/inner"></iframe>`,
  "/inner": () => `<button>Inside</button>`,
  "/lazy": () => `<button>Save</button>${BELOW}<iframe loading="lazy" src="/inner" width="300" height="200"></iframe>`,
  "/clock": () => `<p id="now"></p><script>setInterval(()=>{now.textContent=Date.now()},100)</script>`,
};

async function withPage(run) {
  const browser = discoverBrowserExecutable({ family: "chrome", env: process.env });
  if (!browser) { test.skip("Chrome is unavailable"); return; }
  const root = temporaryRoot("idle-frames");
  const store = openProfileStore(`${root.root}/identities`);
  const identity = createNewtonIdentity(store, { browserFamily: "chrome" });
  const fixture = http.createServer((request, response) => {
    response.setHeader("content-type", "text/html; charset=utf-8");
    response.end(`<!doctype html><title>Page</title>${PAGES[request.url]?.(fixture.address().port) ?? ""}`);
  });
  await new Promise(resolve => fixture.listen(0, "127.0.0.1", resolve));
  const executor = new PageExecutor(await ownedEngineConnection({ executablePath: browser.path, browserFamily: "chrome", profileStore: store, identityId: identity.id, ephemeralIdentity: true }));
  try {
    await executor.start(`http://127.0.0.1:${fixture.address().port}/inner`, { timeoutMs: 15_000 });
    const engine = new SessionEngine("idle-frames", executor);
    const timed = async work => { const from = performance.now(); const result = await work(); return { result, ms: performance.now() - from }; };
    const act = action => timed(() => engine.submit({ commandId: engine.nextCommandId, action, timeoutMs: 15_000, maxBytes: 8192, observe: "none" }));
    const open = async path => assert.equal((await act({ kind: "navigate", url: `http://127.0.0.1:${fixture.address().port}${path}` })).result.reason, "completed");
    await run({ act, open, engine, executor, timed });
  } finally {
    await executor.close().catch(() => undefined);
    fixture.close(); fixture.closeAllConnections(); root.remove();
  }
}
const save = { kind: "semantic", role: "button", name: "Save", exact: true };

test("an embedded frame out of view holds up neither a named action nor a wait", { timeout: 60_000 }, () => withPage(async ({ act, open, executor }) => {
  await open("/undrawn");
  const frames = () => executor.directory.frames(executor.bindPage().pageId).length;
  for (const deadline = Date.now() + 10_000; Date.now() < deadline && frames() < 4;) await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(frames(), 4, "the frame and the two inside it are part of the page");
  for (const action of [{ kind: "click", target: save }, { kind: "click", target: save }, { kind: "wait_for", target: save, state: "visible" }]) {
    const { result, ms } = await act(action);
    assert.equal(result.reason, "completed", JSON.stringify(result));
    assert.ok(ms < 2_000, `${action.kind} took ${ms} ms`);
  }
  // It is still searched: what it holds is found, and two of a name are still two.
  const inside = await act({ kind: "click", target: { ...save, name: "Inside" } });
  assert.equal(inside.result.errorCode, "ambiguous", JSON.stringify(inside.result));
}));

test("a frame that loads only when scrolled to holds up neither a picture nor a settled wait", { timeout: 60_000 }, () => withPage(async ({ act, open, engine, timed }) => {
  await open("/lazy");
  const picture = await timed(() => engine.screenshot({}));
  assert.equal(picture.result.state, "available", JSON.stringify({ ...picture.result, imageData: undefined }));
  assert.ok(picture.ms < 5_000, `the picture took ${picture.ms} ms`);
  await open("/lazy");
  const settled = await act({ kind: "wait_for", state: "settled" });
  assert.equal(settled.result.steps[0].postcondition.condition, "settled", JSON.stringify(settled.result));
}));

test("a clock does not keep a page from being settled", { timeout: 60_000 }, () => withPage(async ({ act, open }) => {
  await open("/clock");
  const settled = await act({ kind: "wait_for", state: "settled" });
  assert.equal(settled.result.steps[0].postcondition.condition, "settled", JSON.stringify(settled.result));
}));
