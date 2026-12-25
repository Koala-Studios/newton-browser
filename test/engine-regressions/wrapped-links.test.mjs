import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";

import { temporaryRoot } from "../../scripts/prototypes/support.mjs";
import { discoverBrowserExecutable } from "../../apps/mcp-server/src/browser-runtime/browser-discovery.ts";
import { createNewtonIdentity, openProfileStore } from "../../apps/mcp-server/src/browser-runtime/profile-store.ts";
import { ownedEngineConnection } from "../../apps/mcp-server/src/browser-runtime/engine-host.ts";
import { PageExecutor } from "../../packages/driver/src/page-executor.ts";
import { CommandContext } from "../../packages/driver/src/command-context.ts";

// Dec 24, on a live article: a link over two lines was refused as covered by its own paragraph, since the middle of the
// box around both lines is the text between them. Over three lines the browser gives three places, taken for no answer.
const link = text => `<a href="#hit" onclick="window.hits=(window.hits||0)+1">${text}</a>`;
// The breaks are where text of this length would wrap. In "/two" the link ends one line and begins the next.
const TWO = `The state is the second largest of them all and ${link("larger than<br>all but")} sixteen countries of the world by its area.`;
const PAGES = {
  "/one": [`The land is ${link("larger than all")} today.`, 1],
  "/two": [TWO, 2],
  "/three": [`The state is ${link("larger than<br>all but sixteen<br>countries")} by its area.`, 3],
  // Its first line is above the page's edge.
  "/above": [`${TWO}<style>p{margin-top:-24px}</style>`, 2],
  // A card: a link around a block, whose own lines are empty.
  "/card": [link(`<span style="display:block;height:60px">larger than</span>`), 1],
};
test("a link over several lines is pressed on one of them", async () => {
  const temp = temporaryRoot("wrapped-links");
  const server = http.createServer((request, response) => {
    const [text] = PAGES[request.url] ?? [""];
    response.setHeader("content-type", "text/html");
    response.end(`<!doctype html><style>html{scrollbar-width:none}body{margin:0;font:16px/24px monospace}p{margin:0;white-space:nowrap}</style><p>${text}</p>`);
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  let executor;
  try {
    const store = openProfileStore(`${temp.root}/identities`), identity = createNewtonIdentity(store, { browserFamily: "chrome" });
    executor = new PageExecutor(await ownedEngineConnection({ executablePath: discoverBrowserExecutable({ family: "chrome" }).path, browserFamily: "chrome", profileStore: store, identityId: identity.id, ephemeralIdentity: true }));
    await executor.start(`${base}/start`);
    const act = async action => {
      const context = new CommandContext(4_000);
      try { return (await executor.act(context, executor.bindPage(), action)).state; }
      catch (error) { return `${error.code ?? error.message}: ${error.detail ?? ""}`; }
      finally { context.dispose(); }
    };
    const evaluate = async expression => { const page = executor.bindPage(); return (await executor.connection.wire.send("Runtime.evaluate", { expression, returnByValue: true }, executor.directory.route(executor.directory.binding(page, 1)))).result.value; };
    const target = { kind: "semantic", role: "link", name: "larger than", exact: false };
    for (const [path, [, lines]] of Object.entries(PAGES)) {
      assert.equal(await act({ kind: "navigate", url: base + path }), "met");
      assert.equal(await evaluate("[...document.querySelector('a').getClientRects()].filter(box=>box.width>=1&&box.height>=1).length"), lines, `${path} is as meant`);
      assert.equal(await act({ kind: "hover", target }), "not_requested", path);
      assert.equal(await act({ kind: "click", target }), "not_requested", path);
      assert.equal(await evaluate("window.hits"), 1, path);
    }
    // One with something really over it is still refused, and says by what.
    assert.equal(await act({ kind: "navigate", url: `${base}/two` }), "met");
    await evaluate(`document.body.insertAdjacentHTML('beforeend','<div id=bar style="position:fixed;inset:0;background:#fff">Wait</div>');0`);
    assert.match(await act({ kind: "click", target }), /^target_covered: .*bar/u);
  } finally { if (executor) await executor.close(); await new Promise(resolve => server.close(resolve)); temp.remove(); }
});
