import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";

import { temporaryRoot } from "../../scripts/prototypes/support.mjs";
import { discoverBrowserExecutable } from "../../apps/mcp-server/src/browser-runtime/browser-discovery.ts";
import { createNewtonIdentity, openProfileStore } from "../../apps/mcp-server/src/browser-runtime/profile-store.ts";
import { EngineHost, ownedEngineConnection } from "../../apps/mcp-server/src/browser-runtime/engine-host.ts";
import { handleEngineMcp } from "../../apps/mcp-server/src/engine-mcp.ts";
import { urlMatches } from "../../packages/driver/src/page-executor.ts";

// Three costs found in 32,000 real calls: an identifier the model writes out each time, a phone width no Chrome window
// goes to, and an address pattern nothing could match.
async function withHost(run) {
  const browser = discoverBrowserExecutable({ family: "chrome", env: process.env });
  if (!browser) { test.skip("Chrome is unavailable"); return; }
  const root = temporaryRoot("call-cost"), store = openProfileStore(`${root.root}/identities`);
  const page = http.createServer((request, response) => {
    response.setHeader("content-type", "text/html");
    if (request.url === "/long") return response.end(`<!doctype html><title>Long</title><style>::-webkit-scrollbar{width:15px}body{margin:0;height:4000px}</style><p id="first"></p><script>document.querySelector("#first").textContent="First drawn at "+document.documentElement.clientWidth</script>`);
    response.end(`<!doctype html><meta name="viewport" content="width=device-width"><title>Shop</title><style>#phone{display:none}@media(max-width:450px){#desk{display:none}#phone{display:block}}</style><h1 id="desk">Desk menu</h1><h1 id="phone">Phone menu</h1><p id="first"></p><script>document.querySelector('#first').textContent='First drawn at '+innerWidth</script>`);
  });
  await new Promise(resolve => page.listen(0, "127.0.0.1", resolve));
  const host = new EngineHost(async () => ownedEngineConnection({ executablePath: browser.path, browserFamily: "chrome", profileStore: store,
    identityId: createNewtonIdentity(store, { browserFamily: "chrome" }).id, ephemeralIdentity: true }));
  let requestId = 0;
  const call = async (name, args) => {
    const reply = await handleEngineMcp(host, { jsonrpc: "2.0", id: ++requestId, method: "tools/call", params: { name, arguments: args } }, { signal: new AbortController().signal });
    return JSON.parse(reply.result.content.find(part => part.type === "text").text);
  };
  try { await run({ call, url: `http://127.0.0.1:${page.address().port}/` }); }
  finally { await host.close(); page.close(); page.closeAllConnections(); root.remove(); }
}

test("a session's identifier is short, a string and its own", { timeout: 60_000 }, () => withHost(async ({ call, url }) => {
  const started = await Promise.all([1, 2, 3].map(() => call("browser.session.start", { url })));
  const ids = started.map(result => result.sessionId);
  assert.equal(new Set(ids).size, 3);
  for (const id of ids) { assert.ok(id.length <= 12, id); assert.ok(Number.isNaN(Number(id)), id); assert.equal((await call("browser.observe", { sessionId: id })).observation.title, "Shop"); }
  assert.equal((await call("browser.observe", { sessionId: "s1" })).errorCode, "session_closed");
}));

test("our own browser goes to a phone's width and back", { timeout: 60_000 }, () => withHost(async ({ call, url }) => {
  const { sessionId } = await call("browser.session.start", { url });
  let commandId = 1;
  for (const [width, height, menu] of [[390, 844, "Phone menu"], [1280, 900, "Desk menu"], [360, 740, "Phone menu"], [430, 932, "Phone menu"], [768, 1024, "Desk menu"]]) {
    const resized = await call("browser.act", { sessionId, command: { commandId: commandId++, action: { kind: "resize", width, height }, timeoutMs: 8_000, observe: "none" } });
    assert.equal(resized.reason, "completed", JSON.stringify(resized));
    const { viewport } = (await call("browser.screenshot", { sessionId })).observation.provenance;
    assert.ok(Math.abs(viewport.width - width) <= 20 && viewport.height === height, JSON.stringify({ width, height, viewport }));
    assert.match((await call("browser.document.read", { sessionId })).observation.text, new RegExp(menu, "u"));
  }
}));

test("a session started at a phone's width draws the page that wide from the start", { timeout: 60_000 }, () => withHost(async ({ call, url }) => {
  const { sessionId } = await call("browser.session.start", { url, viewport: { width: 390, height: 844 } });
  const { text } = (await call("browser.document.read", { sessionId })).observation;
  assert.match(text, /Phone menu/u);
  assert.match(text, /First drawn at 3[789]\d/u);
}));

test("a scrollbar takes no width from a page at a phone's width", { timeout: 60_000 }, () => withHost(async ({ call, url }) => {
  // The page draws a classic 15-pixel scrollbar on every system, as Linux and Windows do by themselves.
  const width = async sessionId => (await call("browser.screenshot", { sessionId })).observation.provenance.viewport.width;
  const { sessionId } = await call("browser.session.start", { url: `${url}long`, viewport: { width: 390, height: 844 } });
  assert.equal(await width(sessionId), 390);
  assert.match((await call("browser.document.read", { sessionId })).observation.text, /First drawn at 390/u);
  let commandId = 1;
  const act = async action => assert.equal((await call("browser.act", { sessionId, command: { commandId: commandId++, action, timeoutMs: 8_000, observe: "none" } })).reason, "completed");
  await act({ kind: "resize", width: 1280, height: 900 }); assert.equal(await width(sessionId), 1265, "a desktop window keeps its scrollbar");
  await act({ kind: "resize", width: 390, height: 844 }); assert.equal(await width(sessionId), 390);
  await act({ kind: "navigate", url: `${url.replace("127.0.0.1", "localhost")}long` }); assert.equal(await width(sessionId), 390, "after another site loads");
}));

test("an address pattern may name a class of characters", () => {
  const product = "https://admin.example.com/store/shop/products/8123?tab=1";
  for (const pattern of ["**/products/[0-9]*", "products/[0-9]", "**/products/[!a-z]*", "*/shop/*[0-9]?tab"]) assert.ok(urlMatches(product, pattern), pattern);
  for (const pattern of ["**/products/[a-z]*", "**/products/[0-9][0-9][0-9][0-9][0-9]*", "**/orders/[0-9]*"]) assert.ok(!urlMatches(product, pattern), pattern);
  assert.ok(!urlMatches("https://admin.example.com/store/shop/products/new", "**/products/[0-9]*"));
  // Characters the address really has are themselves, not a class.
  assert.ok(urlMatches("https://shop.example.com/cart?ids[]=4&ids[a]=5", "ids[a]=5"));
  assert.ok(urlMatches(product, "products") && urlMatches(product, "**/shop/*tab=1") && !urlMatches(product, "**/shop/*tab=2"));
});
