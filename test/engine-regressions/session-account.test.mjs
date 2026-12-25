import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";

import { temporaryRoot } from "../../scripts/prototypes/support.mjs";
import { discoverBrowserExecutable } from "../../apps/mcp-server/src/browser-runtime/browser-discovery.ts";
import { createNewtonIdentity, openProfileStore } from "../../apps/mcp-server/src/browser-runtime/profile-store.ts";
import { EngineHost, ownedEngineConnection } from "../../apps/mcp-server/src/browser-runtime/engine-host.ts";
import { handleEngineMcp } from "../../apps/mcp-server/src/engine-mcp.ts";

// Several stores share one sign-in, so a worker could save in the wrong one: nothing tied a session to a store.
const html = body => `<!doctype html><meta charset="utf-8"><title>t</title><style>html{scrollbar-width:none}body{margin:0}button,a,input{display:block;margin:8px}</style>
<script>window.done=[];const log=what=>window.done.push(what);for(const kind of ['pointerover','pointerdown','keydown','focusin'])addEventListener(kind,()=>log(kind),true)</script>${body}`;
const SAVE = `<button onclick="log('saved')">Save</button><input aria-label="Title" value="a"><select><option>a<option>b</select><input type="checkbox">`;

test("the operator's own browser takes an account too", async t => {
  const asked = [], host = new EngineHost(async () => { throw new Error("not_this_one"); }, async input => { asked.push(input); throw new Error("adapter_unavailable"); });
  t.after(() => host.close());
  for (const where of [{ url: "https://admin.example.com/store/acme" }, { target: { kind: "tab", tabId: 1, instanceId: "i" } }])
    await assert.rejects(host.start({ mode: "existing", ...where, account: [{ url: "https://admin.example.com/store/acme" }] }), error => error.code === "browser_launch_failed");
  assert.equal(asked.length, 2, "both ways reached the browser");
});

test("a session kept to an account sends nothing on a page of another", { timeout: 90_000 }, async t => {
  const browser = discoverBrowserExecutable({ family: "chrome", env: process.env });
  if (!browser) { t.skip("Chrome is unavailable"); return; }
  const root = temporaryRoot("session-account"), store = openProfileStore(`${root.root}/identities`);
  // The account open in the app whose addresses do not say: one for the whole sign-in, as on the server.
  let open = "Other Co";
  const menu = (late = 0) => `<div id="bar"></div><script>setTimeout(()=>{bar.innerHTML='<button aria-label="Account menu" onclick="list.hidden=false"><span>OC</span><span>${open}</span></button>'},${late})</script>
    <div id="list" hidden><input aria-label="Filter" id="filter">${["Other Co", "Acme", "Acme Two"].map(name => `<button role="menuitem" onclick="location='/switch?to=${encodeURIComponent(name)}'">${name}</button>`).join("")}</div>`;
  const fixture = http.createServer((request, response) => {
    const { pathname, searchParams } = new URL(request.url, "http://x"), { port } = fixture.address();
    if (pathname === "/switch") { open = searchParams.get("to"); response.writeHead(302, { location: "/mail" }).end(); return; }
    response.setHeader("content-type", "text/html; charset=utf-8");
    response.end(html(pathname.startsWith("/store/") ? `<h1>${pathname}</h1>${SAVE}<a href="/store/other/products">Other store</a><button onclick="if(confirm('Sure?'))log('sure')">Ask</button><button onclick="window.open('http://localhost:${port}/pop')">Pop up</button><button onclick="window.open('/store/other/pop')">Pop other</button>`
      : pathname === "/hello-again" ? `<input type="password" aria-label="Key"><button onclick="log('signed in')">Go on</button>`
      : pathname === "/mail" ? `${menu(300)}${SAVE}<a href="/mail/editor">Editor</a>` : pathname === "/mail/editor" ? SAVE : SAVE));
  });
  await new Promise(resolve => fixture.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${fixture.address().port}`;
  const host = new EngineHost(() => ownedEngineConnection({ executablePath: browser.path, browserFamily: "chrome", profileStore: store, identityId: createNewtonIdentity(store, { browserFamily: "chrome" }).id, ephemeralIdentity: true }));
  let id = 0, sessionId;
  const call = async (name, args) => JSON.parse((await handleEngineMcp(host, { jsonrpc: "2.0", id: ++id, method: "tools/call", params: { name, arguments: args } }, { signal: new AbortController().signal })).result.content.at(-1).text);
  const act = (action, options = {}) => call("browser.act", { sessionId, command: { commandId: host.session(sessionId).nextCommandId, action, observe: "none", ...options } });
  const button = name => ({ kind: "semantic", role: "button", name });
  const save = options => act({ kind: "click", target: button("Save") }, options);
  const go = path => act({ kind: "navigate", url: `${origin}${path}` });
  const done = async pageId => { const executor = host.executors.get(sessionId); return (await executor.send(executor.directory.binding(executor.bindPage(pageId), 1), "Runtime.evaluate", { expression: "window.done", returnByValue: true })).result.value; };
  const refused = async (receipt, why, pageId) => {
    assert.deepEqual([receipt.errorCode, receipt.reason, receipt.dispatch], ["other_account", "rejected", "not_started"], JSON.stringify(receipt).slice(0, 600));
    assert.match(receipt.detail, why);
    assert.deepEqual(await done(pageId), [], "not even the pointer or the focus reached the page");
  };
  const saved = async (receipt, pageId) => { assert.equal(receipt.reason, "completed", JSON.stringify(receipt).slice(0, 600)); assert.equal((await done(pageId)).at(-1), "saved"); };
  try {
    // The store is in the address.
    ({ sessionId } = await call("browser.session.start", { url: `${origin}/store/other/products`, account: [{ url: `${origin}/store/acme` }] }));
    await refused(await save(), /is at http:\/\/127\.0\.0\.1:\d+\/store\/other\/products, and this session belongs at http:\/\/127\.0\.0\.1:\d+\/store\/acme\. Navigate there/u);
    await refused(await act({ kind: "fill", target: { kind: "semantic", role: "textbox", name: "Title" }, value: "x" }), /store\/other/u);
    await refused(await act({ kind: "press", keys: ["Enter"] }), /store\/other/u);
    const title = { kind: "semantic", role: "textbox", name: "Title" };
    for (const action of [{ kind: "type", target: title, value: "x" }, { kind: "clear", target: title }, { kind: "edit", target: title, match: "a", replacement: "b" }, { kind: "drag", target: button("Save"), to: title },
      { kind: "select", target: { kind: "selector", selector: "select" }, value: "b" }, { kind: "check", target: { kind: "selector", selector: "[type=checkbox]" } }]) await refused(await act(action), /store\/other/u);
    const { observation } = await call("browser.screenshot", { sessionId });
    await refused(await act({ kind: "click_at", captureId: observation.provenance.captureId, x: 30, y: 95 }), /store\/other/u);
    assert.match((await call("browser.document.read", { sessionId })).observation.text, /store\/other/u, "reading goes on");
    assert.equal((await act({ kind: "scroll", x: 0, y: 10 })).reason, "completed");
    assert.equal((await go("/store/acme/products")).reason, "completed", "and so does the way back");
    await saved(await save());

    // A step that leads to another store ends the run before the next one is sent.
    await go("/store/acme");
    const run = await act({ kind: "sequence", steps: [{ kind: "click", target: { kind: "semantic", role: "link", name: "Other store" } }, { kind: "wait_for", url: "*/store/other/*" }, { kind: "click", target: button("Save") }] });
    assert.deepEqual([run.stoppedAt, run.steps.at(-1).errorCode, run.steps.at(-1).dispatch, await done()], [2, "other_account", "not_started", []], JSON.stringify(run).slice(0, 600));

    // Signing in on the way, under whatever address, and pop-ups.
    await go("/hello-again");
    assert.equal((await act({ kind: "click", target: button("Go on") })).reason, "completed", "a page that asks for a password");
    await go("/settings");
    await refused(await save(), /\/settings/u);
    await go("/store/acme");
    const popped = async name => { const before = (await call("browser.pages.list", { sessionId })).pages.length; await act({ kind: "click", target: button(name) });
      for (let tries = 0; tries < 60; tries++) { const { pages } = await call("browser.pages.list", { sessionId }), page = pages.at(-1); if (pages.length > before && page.url?.includes("pop")) return page.pageId; await new Promise(resolve => setTimeout(resolve, 50)); } assert.fail("no pop-up"); };
    let pageId = await popped("Pop up");
    await saved(await save({ pageId }), pageId);
    pageId = await popped("Pop other");
    await refused(await save({ pageId }), /store\/other\/pop/u, pageId);
    assert.equal((await act({ kind: "close_page" }, { pageId })).reason, "completed");

    // A page dialog holds up neither the check nor the answer.
    await act({ kind: "click", target: button("Ask") });
    assert.equal((await act({ kind: "dialog_accept" })).reason, "completed");
    assert.equal((await done()).at(-1), "sure");
    await host.stop(sessionId);

    // The account is only on the page, in its menu button, which comes a moment after the page.
    ({ sessionId } = await call("browser.session.start", { url: `${origin}/mail/editor`, account: { url: `${origin}/mail`, name: "Acme", target: button("Account menu") } }));
    await refused(await save(), /does not show its account.*belongs to "Acme".*Navigate to http/u);
    await go("/mail");
    await refused(await save(), /is in "Other Co", and this session belongs to "Acme"/u);
    // Choosing the account is the only thing that goes through; one that merely begins alike does not.
    assert.equal((await act({ kind: "click", target: button("Account menu") })).reason, "completed");
    assert.equal((await act({ kind: "fill", target: { kind: "semantic", role: "textbox", name: "Filter" }, value: "Acme" })).reason, "completed");
    assert.equal((await act({ kind: "fill", target: { kind: "semantic", role: "textbox", name: "Title" }, value: "Sale" })).errorCode, "other_account");
    assert.equal((await act({ kind: "click", target: { kind: "semantic", role: "menuitem", name: "Acme Two" } })).errorCode, "other_account");
    assert.equal(open, "Other Co");
    assert.equal((await act({ kind: "click", target: { kind: "semantic", role: "menuitem", name: "Acme" }, waitFor: { url: "*/mail" } })).reason, "completed");
    for (let tries = 0; open !== "Acme" && tries < 40; tries++) await new Promise(resolve => setTimeout(resolve, 50));
    await go("/mail");
    await saved(await save());
    // A page of the app without the menu, reached in a tab that just showed the account.
    await go("/mail/editor");
    await saved(await save());
    // Another worker switched the shared sign-in: the next page that shows it is refused, and the remembered account with it.
    open = "Acme Two";
    await go("/mail");
    await refused(await save(), /is in "Acme Two"/u);
    await go("/mail/editor");
    await refused(await save(), /does not show its account/u);
    await host.stop(sessionId);

    // Off unless asked for; and an account that cannot be told is refused at the start.
    ({ sessionId } = await call("browser.session.start", { url: `${origin}/store/other` }));
    await saved(await save());
    await host.stop(sessionId);

    // A session whose browser was closed while idle comes back kept to the same account.
    host.idleMs = 400;
    ({ sessionId } = await call("browser.session.start", { url: `${origin}/store/other`, accounts: `${origin}/store/acme` }));
    for (let tries = 0; !host.opened.get(sessionId).closed && tries < 100; tries++) await new Promise(resolve => setTimeout(resolve, 50));
    host.idleMs = 60_000;
    await call("browser.observe", { sessionId });
    await refused(await save(), /store\/other/u);

    const wrong = await call("browser.session.start", { url: origin, account: [{ url: origin }] });
    assert.deepEqual([wrong.errorCode, /names no account/u.test(wrong.detail)], ["invalid_arguments", true], JSON.stringify(wrong));
  } finally {
    await host.close();
    fixture.closeAllConnections(); await new Promise(resolve => fixture.close(resolve));
    root.remove();
  }
});
