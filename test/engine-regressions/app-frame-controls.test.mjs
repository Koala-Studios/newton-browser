import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";

import { temporaryRoot } from "../../scripts/prototypes/support.mjs";
import { discoverBrowserExecutable } from "../../apps/mcp-server/src/browser-runtime/browser-discovery.ts";
import { createNewtonIdentity, openProfileStore } from "../../apps/mcp-server/src/browser-runtime/profile-store.ts";
import { ownedEngineConnection } from "../../apps/mcp-server/src/browser-runtime/engine-host.ts";
import { PageExecutor } from "../../packages/driver/src/page-executor.ts";
import { SessionEngine } from "../../packages/driver/src/session-engine.ts";

// A store admin embeds an app in a cross-site frame (seen Dec 1, test/evidence/bugs.md). In the operator's own
// Chrome that frame is throttled, Chromium withholds role queries into it, and observe's bounded tree expansion never
// reached the app's deep controls: the frame gave no nodes, every step took a screenshot and a coordinate click.
// The app's row actions are icons whose tooltip names them only on hover, so they need their row to tell them apart.
const ICON = `<svg viewBox="0 0 20 20" focusable="false" aria-hidden="true"><path d="M0 0h20v20H0z"/></svg>`;
// Nested groups, as an app's cards and layout sections read: each is a node the accessibility tree keeps.
// The chat frame inside the app is on a third site ([::1]), so it is a cross-site frame inside a cross-site frame.
const deep = (html, depth = 8) => '<div role="group">'.repeat(depth) + html + "</div>".repeat(depth);
const ROW = name => `<tr><td>${deep(`<a href="/edit?rule=${encodeURIComponent(name)}">${name}</a>`, 3)}</td><td>${deep("Product", 3)}</td>
<td>${deep(`<button type="button" onclick="document.title='paused ${name}'">${ICON}</button><a href="/analytics?rule=${encodeURIComponent(name)}">${ICON}</a>`, 3)}</td></tr>`;
const RULES = ["December gift", "Buy 3 get 1", ...Array.from({ length: 10 }, (_, index) => `Rule ${index + 3}`)];
const WIDGET = `<!doctype html><button type="button">Open chat</button>`;
const APP = port => `<!doctype html><meta charset="utf-8"><title>Rules</title><main>
${Array.from({ length: 60 }, (_, card) => deep(`<h2>Card ${card}</h2><p>Some <b>text</b> about card ${card}.</p>`)).join("")}
${deep(`<button type="button" onclick="document.title='create'">Create rule</button>`)}
${deep(`<table><thead><tr><th>Rule name</th><th>Trigger</th><th>Actions</th></tr></thead><tbody>${RULES.map(ROW).join("")}</tbody></table>`)}
</main>
<iframe title="Chat" style="position:fixed;right:0;bottom:0;width:120px;height:60px;border:0" src="http://[::1]:${port}/widget"></iframe>`;
// The admin around the app is large: a read scoped to the app's iframe must not spend its bound on the iframe's siblings.
const ADMIN = (port, top) => `<!doctype html><meta charset="utf-8"><title>Admin</title>
<header><input aria-label="Search"><button>Notifications</button></header>
<main>${Array.from({ length: 40 }, (_, section) => deep(`<a href="/section/${section}">Section ${section}</a>`, 3)).join("")}
<iframe name="app-iframe" title="Rules app" style="position:absolute;top:${top}px;width:900px;height:700px;border:0" src="http://localhost:${port}/app"></iframe></main>`;

async function withApp(top, run) {
  const browser = discoverBrowserExecutable({ family: "chrome", env: process.env });
  if (!browser) { test.skip("Chrome is unavailable"); return; }
  const root = temporaryRoot("app-frame-controls");
  const store = openProfileStore(`${root.root}/identities`);
  const identity = createNewtonIdentity(store, { browserFamily: "chrome" });
  const fixture = http.createServer((request, response) => {
    response.setHeader("content-type", "text/html; charset=utf-8");
    const path = new URL(request.url, "http://fixture").pathname, port = fixture.address().port;
    response.end(path === "/app" ? APP(port) : path === "/widget" ? WIDGET : ADMIN(port, top));
  });
  await new Promise(resolve => fixture.listen(0, "::", resolve));
  const owned = await ownedEngineConnection({ executablePath: browser.path, browserFamily: "chrome", profileStore: store, identityId: identity.id, ephemeralIdentity: true });
  const executor = new PageExecutor(owned);
  try {
    await executor.start(`http://127.0.0.1:${fixture.address().port}/`, { timeoutMs: 15_000 });
    const page = executor.bindPage();
    for (const deadline = Date.now() + 5000; Date.now() < deadline && executor.directory.frames(page.pageId).length < 3;) await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(executor.directory.frames(page.pageId).length, 3, "the app frame and its chat frame attached");
    // Attached is not loaded: a frame still on its first empty document leaves a read truthfully incomplete.
    const loaded = async () => (await Promise.all(executor.directory.frames(page.pageId).map(frame => executor.send(executor.directory.binding(frame, 1), "Runtime.evaluate",
      { expression: "document.readyState==='complete'&&location.href!=='about:blank'", returnByValue: true }).then(reply => reply.result.value === true, () => false)))).every(Boolean);
    let ready = false;
    for (const deadline = Date.now() + 5000; !(ready = await loaded()) && Date.now() < deadline;) await new Promise(resolve => setTimeout(resolve, 50));
    assert.ok(ready, "every frame loaded");
    await run(new SessionEngine("app-frame-controls", executor), executor);
  } finally {
    await executor.close().catch(() => undefined);
    await owned.close?.().catch(() => undefined);
    fixture.close();
    root.remove();
  }
}

const named = (observation, role, name) => observation.nodes.filter(node => node.role === role && node.name === name);

test("a throttled cross-site app frame's deep controls come back with refs", async () => {
  // Below the fold Chromium throttles the frame and withholds its role queries, as in a background tab of the operator's Chrome.
  await withApp(2400, async engine => {
    const page = await engine.observe({ maxBytes: 16384 });
    assert.equal(named(page, "button", "Create rule").length, 1, JSON.stringify(page));
    const query = await engine.observe({ maxBytes: 8192, query: { role: "button", text: "Create rule" } });
    assert.equal(query.state, "available", JSON.stringify(query));
    assert.equal(named(query, "button", "Create rule").length, 1, JSON.stringify(query));
  });
});

test("a read scoped to the app frame is whole, and unnamed row actions carry their row", async () => {
  await withApp(0, async (engine, executor) => {
    const scoped = await engine.observe({ maxBytes: 16384, scope: { kind: "selector", selector: "iframe[name=app-iframe]" } });
    assert.equal(scoped.state, "available", JSON.stringify(scoped));
    assert.equal(named(scoped, "button", "Create rule").length, 1);
    // A frame the app embeds (its chat launcher, on a third site) is inside a read scoped to the app's frame.
    assert.equal(named(scoped, "button", "Open chat").length, 1, JSON.stringify(scoped));
    const rows = nodes => nodes.map(node => node.context?.find(item => item.role === "row")?.name);
    const pause = named(scoped, "button", "");
    assert.deepEqual(rows(pause), RULES, JSON.stringify(scoped));
    assert.deepEqual(rows(named(scoped, "link", "").filter(node => node.href?.includes("analytics"))), RULES);
    // A read scoped to the table inside the frame reaches every row's icons too.
    const table = await engine.observe({ maxBytes: 16384, scope: { kind: "selector", selector: "table" } });
    assert.equal(table.state, "available", JSON.stringify(table));
    assert.deepEqual(rows(named(table, "button", "")), RULES);
    // Named controls keep their view: a row context is added only where the control has no name of its own.
    assert.equal(named(scoped, "link", "December gift")[0].context, undefined);
    const clicked = await engine.submit({ commandId: 1, action: { kind: "click", target: { kind: "ref", ref: pause[1].ref } }, timeoutMs: 10_000, maxBytes: 8192, observe: "none" });
    assert.equal(clicked.reason, "completed", JSON.stringify(clicked));
    const titles = async () => Promise.all(executor.directory.frames(executor.bindPage().pageId).map(async frame =>
      (await executor.send(executor.directory.binding(frame, 1), "Runtime.evaluate", { expression: "document.title", returnByValue: true })).result.value));
    const title = async () => (await titles()).find(value => value.startsWith("paused")) ?? "";
    for (const deadline = Date.now() + 2000; Date.now() < deadline && await title() !== "paused Buy 3 get 1";) await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(await title(), "paused Buy 3 get 1");
  });
});
