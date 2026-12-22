import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { temporaryRoot } from "../scripts/prototypes/support.mjs";
import { SiteNotes } from "../apps/mcp-server/src/site-notes.ts";
import { EngineHost } from "../apps/mcp-server/src/browser-runtime/engine-host.ts";
import { handleEngineMcp } from "../apps/mcp-server/src/engine-mcp.ts";

function notes(t, files) {
  const temp = temporaryRoot("site-notes"); t.after(() => temp.remove());
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(temp.root, name), text);
  return new SiteNotes(temp.root);
}

test("a note belongs to its host or to every host under it, once a session", t => {
  const site = notes(t, { "shop.example.com.md": "Shop note", "example.org.md": "Org note", "big.example.com.md": "x".repeat(7000), "com.md": "never" });
  assert.deepEqual(site.take("a", "https://shop.example.com/products"), { site: "shop.example.com", note: "Shop note" });
  assert.equal(site.take("a", "https://shop.example.com/other"), undefined);
  assert.equal(site.take("b", "https://shop.example.com/")?.note, "Shop note", "another session has not read it");
  assert.equal(site.take("a", "https://www.example.org/")?.site, "example.org");
  assert.equal(site.take("a", "https://app.example.org/"), undefined, "the same note is not repeated for a sibling host");
  for (const url of ["https://notshop.example.com/", "https://big.example.com/", "https://example.com/", "about:blank", undefined, "https://..%2fshop/"]) assert.equal(site.take("c", url), undefined, String(url));
});

test("a session is handed the note where it lands, beside the page and never from it", async t => {
  let url = "about:blank";
  const host = new EngineHost(async () => ({ rootTargetId: "tab_1", epoch: "e", claimGeneration: 1, signal: new AbortController().signal, close: async () => {}, wire: { onEvent: () => () => {}, async send(method, params) {
    if (method === "Target.attachToTarget") return { sessionId: "tab_1" };
    if (method === "Page.navigate") { url = params.url; return {}; }
    if (method === "Page.getFrameTree") return { frameTree: { frame: { id: "frame", loaderId: url, url } } };
    if (method === "Accessibility.getFullAXTree") return { nodes: [] };
    return {};
  } } }));
  t.after(() => host.close());
  host.siteNotes = notes(t, { "shop.example.com.md": "Save sits at the top." });
  let id = 0;
  const call = async (name, args) => JSON.parse((await handleEngineMcp(host, { jsonrpc: "2.0", id: ++id, method: "tools/call", params: { name, arguments: args } }, { signal: new AbortController().signal })).result.content.at(-1).text);
  const started = await call("browser.session.start", { url: "https://shop.example.com/products" });
  assert.deepEqual(started.siteNote, { site: "shop.example.com", note: "Save sits at the top." });
  assert.equal((await call("browser.observe", { sessionId: started.sessionId })).siteNote, undefined);
  const other = await call("browser.session.start", { url: "https://elsewhere.example/" });
  assert.ok(other.sessionId); assert.equal(other.siteNote, undefined);
});
