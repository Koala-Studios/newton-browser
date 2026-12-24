import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import test from "node:test";
import zlib from "node:zlib";

import { temporaryRoot } from "../../scripts/prototypes/support.mjs";
import { discoverBrowserExecutable } from "../../apps/mcp-server/src/browser-runtime/browser-discovery.ts";
import { createNewtonIdentity, openProfileStore } from "../../apps/mcp-server/src/browser-runtime/profile-store.ts";
import { EngineHost, ownedEngineConnection } from "../../apps/mcp-server/src/browser-runtime/engine-host.ts";
import { handleEngineMcp } from "../../apps/mcp-server/src/engine-mcp.ts";

// An operator often keeps a site zoomed out. At 80% every picture of it was 56% larger than the page, a third of it
// blank; above 100% its right and bottom edges were missing; and a password's mask was drawn beside the password.
const PAGE = `<!doctype html><title>Zoomed</title><style>html{scrollbar-width:none}body{margin:0;height:3000px;background:#0f0}
button{position:absolute;right:0;top:300px;width:100px;height:60px;border:0;background:#f00;color:#f00}
input{position:absolute;left:500px;top:200px;width:200px;height:40px;border:0;padding:0;background:#00f;color:#00f}
hr{position:absolute;margin:0;border:0;left:0;top:2000px;width:100px;height:100px;background:#ff0}</style>
<button>Go</button><input type="password" value="x"><hr><p id="out"></p><script>document.querySelector("button").onclick=()=>{document.querySelector("#out").textContent="pressed"}</script>`;

async function withZoom(zoom, run) {
  const browser = discoverBrowserExecutable({ family: "chrome", env: process.env });
  if (!browser) { test.skip("Chrome is unavailable"); return; }
  const root = temporaryRoot("zoomed-tab"), store = openProfileStore(`${root.root}/identities`);
  const server = http.createServer((_request, response) => { response.setHeader("content-type", "text/html"); response.end(PAGE); });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const host = new EngineHost(async () => {
    const identity = createNewtonIdentity(store, { browserFamily: "chrome" });
    fs.mkdirSync(path.join(identity.path, "Default"), { recursive: true });
    fs.writeFileSync(path.join(identity.path, "Default", "Preferences"), JSON.stringify({ partition: { default_zoom_level: { x: Math.log(zoom) / Math.log(1.2) } } }));
    return ownedEngineConnection({ executablePath: browser.path, browserFamily: "chrome", profileStore: store, identityId: identity.id, ephemeralIdentity: true });
  });
  let requestId = 0;
  const call = async (name, args) => {
    const reply = await handleEngineMcp(host, { jsonrpc: "2.0", id: ++requestId, method: "tools/call", params: { name, arguments: args } }, { signal: new AbortController().signal });
    const image = reply.result.content.find(part => part.type === "image");
    return { ...JSON.parse(reply.result.content.find(part => part.type === "text").text), ...(image ? { png: decode(image.data) } : {}) };
  };
  try { await run({ call, url: `http://127.0.0.1:${server.address().port}/` }); }
  finally { await host.close(); server.close(); server.closeAllConnections(); root.remove(); }
}

/** An 8-bit RGB(A) PNG's size and a reader of its pixels. */
function decode(base64) {
  const bytes = Buffer.from(base64, "base64"), data = [];
  let width = 0, height = 0, channels = 4;
  for (let at = 8; at < bytes.length;) {
    const length = bytes.readUInt32BE(at), type = bytes.toString("ascii", at + 4, at + 8), body = bytes.subarray(at + 8, at + 8 + length);
    if (type === "IHDR") { width = body.readUInt32BE(0); height = body.readUInt32BE(4); channels = body[9] === 6 ? 4 : 3; }
    if (type === "IDAT") data.push(body);
    at += 12 + length;
  }
  const raw = zlib.inflateSync(Buffer.concat(data)), stride = width * channels, rows = [];
  for (let row = 0, previous = Buffer.alloc(stride); row < height; row++) {
    const filter = raw[row * (stride + 1)], line = Buffer.from(raw.subarray(row * (stride + 1) + 1, (row + 1) * (stride + 1)));
    for (let index = 0; index < stride; index++) {
      const left = index >= channels ? line[index - channels] : 0, up = previous[index], corner = index >= channels ? previous[index - channels] : 0;
      const guess = left + up - corner, a = Math.abs(guess - left), b = Math.abs(guess - up), c = Math.abs(guess - corner);
      line[index] = (line[index] + [0, left, up, (left + up) >> 1, a <= b && a <= c ? left : b <= c ? up : corner][filter]) & 255;
    }
    rows.push(line); previous = line;
  }
  return { width, height, at: (x, y) => [...rows[Math.round(y)].subarray(Math.round(x) * channels, Math.round(x) * channels + 3)] };
}
const near = (actual, expected, what) => assert.ok(Math.abs(actual - expected) <= 2, `${what}: ${actual}, not ${expected}`);

for (const zoom of [0.8, 1.25]) test(`a page zoomed to ${zoom * 100}% is pictured whole, at the size it says, with its password covered`, { timeout: 60_000 }, () => withZoom(zoom, async ({ call, url }) => {
  const { sessionId } = await call("browser.session.start", { url });
  const { png, observation: { provenance: { viewport, captureId } } } = await call("browser.screenshot", { sessionId });
  near(viewport.width, 1280 / zoom, "the page is zoomed");
  near(png.width, viewport.width, "picture width"); near(png.height, viewport.height, "picture height");
  const red = [viewport.width - 50, 330];
  assert.deepEqual(png.at(...red), [255, 0, 0]);
  assert.deepEqual(png.at(png.width - 5, png.height - 5), [0, 255, 0]);
  for (const [x, y] of [[505, 205], [600, 220], [695, 235]]) assert.notDeepEqual(png.at(x, y), [0, 0, 255], `password shown at ${x},${y}`);
  assert.deepEqual(png.at(720, 220), [0, 255, 0]);

  // What is read off the picture is what gets pressed.
  const pressed = await call("browser.act", { sessionId, command: { commandId: 1, action: { kind: "click_at", captureId, x: red[0], y: red[1] }, observe: "none" } });
  assert.equal(pressed.reason, "completed", JSON.stringify(pressed));
  assert.match((await call("browser.document.read", { sessionId })).observation.text, /pressed/u);

  // A clip, a smaller scale, the whole page and a scrolled page are measured the same way.
  const clip = (await call("browser.screenshot", { sessionId, fullPage: true, clip: { x: 0, y: 1990, width: 200, height: 120 }, scale: 0.5 })).png;
  near(clip.width, 100, "clip width"); near(clip.height, 60, "clip height");
  assert.deepEqual(clip.at(25, 30), [255, 255, 0]); assert.deepEqual(clip.at(75, 30), [0, 255, 0]);
  const below = (await call("browser.screenshot", { sessionId, clip: { x: 0, y: 1990, width: 200, height: 120 } })).png;
  assert.deepEqual(below.at(50, 60), [255, 255, 0], "a clip below the fold shows what is there without fullPage");
  const whole = (await call("browser.screenshot", { sessionId, fullPage: true })).png;
  near(whole.width, viewport.width, "full page width"); assert.ok(whole.height >= 3000 && whole.height <= 3020, `full page height ${whole.height}`);
  assert.deepEqual(whole.at(50, 2050), [255, 255, 0]);
  const scrolled = await call("browser.act", { sessionId, command: { commandId: 2, action: { kind: "scroll", x: 0, y: 1800 }, observe: "screenshot" } });
  assert.equal(scrolled.observation.state, "available", JSON.stringify(scrolled));
  // Chrome on Linux moves a zoomed page by the wheel's pixels over its zoom, so the place is read, not assumed.
  assert.deepEqual(scrolled.png.at(50, 2050 - scrolled.observation.provenance.clip.y), [255, 255, 0]);
}));
