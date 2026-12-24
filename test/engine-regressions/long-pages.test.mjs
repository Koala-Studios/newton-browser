import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";

import { temporaryRoot } from "../../scripts/prototypes/support.mjs";
import { createBrowserEngine } from "../../apps/mcp-server/src/embedding.ts";

const article = parts => `<!doctype html><title>Long</title><main>${Array.from({ length: parts }, (_, index) => `<section><h3>Part ${index}</h3><p>Some words of an article with <b>bold</b> and <a href="/x${index}">link ${index}</a>. </p><ul><li>One</li><li>Two</li></ul></section>`).join("")}</main>`;

test("a long flat page is read by its controls and its text, at a cost that grows with it and not with its square", { timeout: 90_000 }, async t => {
  const temp = temporaryRoot("long-pages");
  const server = http.createServer((request, response) => { response.setHeader("content-type", "text/html"); response.end(article(Number(request.url.slice(1)))); });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const engine = createBrowserEngine({ configDirectory: temp.root });
  const read = result => JSON.parse(result.content.at(-1).text);
  try {
    const url = parts => `http://127.0.0.1:${server.address().port}/${parts}`;
    const { sessionId, errorCode } = read(await engine.call("browser.session.start", { url: url(500) }));
    if (errorCode) { t.skip(`browser unavailable: ${errorCode}`); return; }
    // The quickest of a few, as the machine may be busy.
    const text = async parts => {
      let quickest = Infinity, last;
      for (let round = 0; round < 6; round++) {
        const from = performance.now();
        last = read(await engine.call("browser.document.read", { sessionId, maxBytes: 65_536 })).observation;
        quickest = Math.min(quickest, performance.now() - from);
      }
      assert.match(last.text, /^### Part 0\nSome words of an article with bold and link 0 <[^>]+\/x0>\.\nOne\nTwo\n### Part 1\n/u, `${parts} parts`);
      return quickest;
    };
    const short = await text(500);
    await engine.call("browser.act", { sessionId, command: { commandId: 1, action: { kind: "navigate", url: url(2000) }, observe: "none" } });
    const long = await text(2000);
    assert.ok(long < short * 8, `4 times the page took ${(long / short).toFixed(1)} times as long`);
    // Its tree does not fit in one reply: it said there was nothing to see.
    const { observation } = read(await engine.call("browser.observe", { sessionId }));
    assert.ok(observation.nodes.some(node => node.role === "link" && node.name === "link 0"), JSON.stringify(observation).slice(0, 400));
  } finally { await engine.close(); server.close(); server.closeAllConnections(); temp.remove(); }
});
