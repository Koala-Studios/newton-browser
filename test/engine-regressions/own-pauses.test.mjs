import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";

import { temporaryRoot } from "../../scripts/prototypes/support.mjs";
import { createBrowserEngine } from "../../apps/mcp-server/src/embedding.ts";

// Pauses of the engine's own, for something that may or may not come. Each now ends with the event that settles it.
const PAGES = {
  "/": `<title>Shop</title><style>html{scrollbar-width:none}#later{transition:opacity .4s}</style><button onclick="say('first');setTimeout(()=>say('pause'),60)">First</button><button onclick="say('second')">Second</button>
    <button id="later" onclick="this.style.opacity=.5;setTimeout(()=>{location.href='/next'},200)">Later</button><button onclick="requestAnimationFrame(()=>{location.href='/next'})">Frame</button><main></main><script>const say=word=>document.querySelector('main').append(word+' ')</script>`,
  // An ad that a page puts in anew five times a second.
  "/ads": `<title>Ads</title><style>html{scrollbar-width:none}</style><h1>Offers</h1><script>let turns=0;setInterval(()=>{turns++;document.title='Ads '+turns;document.querySelector('iframe')?.remove();document.body.append(Object.assign(document.createElement('iframe'),{srcdoc:'ad '+turns}))},200)</script>`,
  "/next": "<title>Next</title><h1>The next page</h1>",
};
async function withEngine(t, run) {
  const temp = temporaryRoot("own-pauses");
  const server = http.createServer((request, response) => { response.setHeader("content-type", "text/html"); response.end(`<!doctype html>${PAGES[request.url] ?? ""}`); });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const engine = createBrowserEngine({ configDirectory: temp.root });
  const read = result => ({ ...JSON.parse(result.content.at(-1).text), image: result.content.find(part => part.type === "image") });
  try {
    const url = `http://127.0.0.1:${server.address().port}`, { sessionId, errorCode } = read(await engine.call("browser.session.start", { url: `${url}/` }));
    if (errorCode) { t.skip(`browser unavailable: ${errorCode}`); return; }
    let commandId = 0;
    await run({ url, call: async (tool, args = {}) => read(await engine.call(tool, { sessionId, ...args })),
      act: async (action, observe = "none") => read(await engine.call("browser.act", { sessionId, command: { commandId: ++commandId, action, observe } })) });
  } finally { await engine.close(); server.close(); server.closeAllConnections(); temp.remove(); }
}
const click = name => ({ kind: "click", target: { kind: "semantic", role: "button", name } });

test("a click that loads nothing is over once the page drew after it, and one that does still says so", { timeout: 60_000 }, t => withEngine(t, async ({ url, act }) => {
  let order = "";
  // A busy machine may be slower than the page's timer now and then, never every time.
  for (let round = 0; round < 8 && !order.startsWith("first second"); round++) {
    await act({ kind: "navigate", url: `${url}/` });
    order = (await act({ kind: "sequence", steps: [click("First"), click("Second"), { kind: "wait_for", text: "pause" }] }, { kind: "document", scope: { kind: "selector", selector: "main" } })).observation.text;
  }
  assert.match(order, /^first second pause/u, "the second click does not wait out a pause after the first");
  const frame = await act(click("Frame"));
  assert.equal(frame.steps[0].navigation?.state, "started", JSON.stringify(frame));
}));

test("a document the page starts loading during its transition is the one in the picture", { timeout: 60_000 }, t => withEngine(t, async ({ act }) => {
  const later = await act(click("Later"), "screenshot");
  assert.match(later.observation.url ?? "", /\/next$/u, JSON.stringify({ ...later, image: undefined }));
  assert.ok(later.image);
}));

test("a picture is taken at once, not after a quiet moment a page may never have", { timeout: 60_000 }, t => withEngine(t, async ({ url, act, call }) => {
  await act({ kind: "navigate", url: `${url}/ads` });
  const turns = async () => Number(/\d+/u.exec((await call("browser.observe", { maxBytes: 2048 })).observation.title)?.[0] ?? 0);
  const before = await turns(), shot = await call("browser.screenshot", { timeoutMs: 12_000 }), after = await turns();
  assert.ok(shot.image, JSON.stringify({ ...shot, image: undefined }));
  assert.ok(after - before < 35, `the page replaced its ad ${after - before} times meanwhile`);
}));
