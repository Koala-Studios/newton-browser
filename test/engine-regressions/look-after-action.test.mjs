import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";

import { temporaryRoot } from "../../scripts/prototypes/support.mjs";
import { createBrowserEngine } from "../../apps/mcp-server/src/embedding.ts";

// Workers followed 217 of 1,576 actions with a second call, for the text or for a smaller or full-page picture, because
// an action's answer could bring neither.
const PAGE = `<!doctype html><title>Orders</title><style>html{scrollbar-width:none}body{margin:0;height:3000px}</style><button onclick="document.querySelector('main').textContent='Order 12 shipped'">Ship</button><nav>Menu</nav><main>Order 12 open</main>`;

test("an action's answer brings the text or the picture its caller would have asked for next", { timeout: 60_000 }, async t => {
  const temp = temporaryRoot("look-after-action");
  const server = http.createServer((_request, response) => { response.setHeader("content-type", "text/html"); response.end(PAGE); });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const engine = createBrowserEngine({ configDirectory: temp.root });
  const read = result => ({ ...JSON.parse(result.content.at(-1).text), image: result.content.find(part => part.type === "image") });
  try {
    const { sessionId, errorCode } = read(await engine.call("browser.session.start", { url: `http://127.0.0.1:${server.address().port}/`, viewport: { width: 1000, height: 800 } }));
    if (errorCode) { t.skip(`browser unavailable: ${errorCode}`); return; }
    let commandId = 0;
    const act = async (action, observe) => read(await engine.call("browser.act", { sessionId, command: { commandId: ++commandId, action, observe } }));
    const size = image => { const bytes = Buffer.from(image.data, "base64"); return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)]; };
    const ship = { kind: "click", target: { kind: "semantic", role: "button", name: "Ship" } }, main = { kind: "selector", selector: "main" };

    const text = await act(ship, { kind: "document", scope: main });
    assert.equal(text.reason, "completed", JSON.stringify(text));
    assert.match(text.observation.text, /Order 12 shipped/u); assert.doesNotMatch(text.observation.text, /Menu/u);
    assert.match((await act({ kind: "reload" }, "document")).observation.text, /Order 12 open/u);

    const small = await act(ship, { kind: "screenshot", scale: 0.5 });
    assert.deepEqual(size(small.image), [500, 400]);
    // Its points are still read off the returned image.
    assert.equal((await act({ kind: "click_at", captureId: small.observation.provenance.captureId, x: 8, y: 5 }, "none")).steps[0].hit.name, "Ship");
    const whole = await act({ kind: "scroll", x: 0, y: 100 }, { kind: "screenshot", fullPage: true, scale: 0.2 });
    assert.equal(size(whole.image)[0], 200); assert.ok(size(whole.image)[1] >= 600, String(size(whole.image)));

    // A part that is not there is said beside the action's own outcome.
    const missing = await act(ship, { kind: "document", scope: { kind: "selector", selector: "#none" } });
    assert.equal(missing.reason, "completed"); assert.equal(missing.observation.state, "unavailable"); assert.match(missing.observation.detail, /#none/u);
    commandId = missing.nextCommandId - 1;
    for (const observe of ["text", { kind: "screenshot", scope: main }, { kind: "document", scale: 0.5 }, { kind: "screenshot", scale: 3 }, { kind: "none", fullPage: true }, { scale: 0.5 }]) {
      const refused = await act(ship, observe); commandId--;
      assert.equal(refused.errorCode, "invalid_arguments", JSON.stringify([observe, refused]));
      assert.ok(refused.detail || refused.expected, `says why: ${JSON.stringify(observe)}`);
    }
  } finally { await engine.close(); server.close(); server.closeAllConnections(); temp.remove(); }
});
