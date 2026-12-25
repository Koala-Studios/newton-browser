import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import test from "node:test";

import { temporaryRoot } from "../../scripts/prototypes/support.mjs";
import { discoverBrowserExecutable } from "../../apps/mcp-server/src/browser-runtime/browser-discovery.ts";
import { createNewtonIdentity, openProfileStore } from "../../apps/mcp-server/src/browser-runtime/profile-store.ts";
import { EngineHost, ownedEngineConnection } from "../../apps/mcp-server/src/browser-runtime/engine-host.ts";
import { handleEngineMcp } from "../../apps/mcp-server/src/engine-mcp.ts";
import { SiteNotes } from "../../apps/mcp-server/src/site-notes.ts";

// Three workers spent most of a day in an app shown inside another site's admin. The note for that app could never be
// given: notes were found by the page's own address only.
test("a session gets the note of an app the page shows in a frame, once, and none for frames nobody sees", { timeout: 60_000 }, async t => {
  const browser = discoverBrowserExecutable({ family: "chrome", env: process.env });
  if (!browser) { t.skip("Chrome is unavailable"); return; }
  const root = temporaryRoot("embedded-app-notes"), notes = path.join(root.root, "sites");
  fs.mkdirSync(notes);
  for (const [name, text] of Object.entries({ "127.0.0.1.md": "Admin note", "app.localhost.md": "App note", "helper.localhost.md": "Helper note" })) fs.writeFileSync(path.join(notes, name), text);
  const store = openProfileStore(`${root.root}/identities`);
  const fixture = http.createServer((request, response) => {
    const { port } = fixture.address(), frame = (host, style) => `<iframe src="http://${host}.localhost:${port}/inner" style="border:0;${style}"></iframe>`;
    response.setHeader("content-type", "text/html; charset=utf-8");
    response.end(`<!doctype html><title>t</title><style>html{scrollbar-width:none}</style>${request.url === "/inner" ? "<button>Inside</button>"
      : request.url === "/app" ? `${frame("app", "width:600px;height:400px")}${frame("helper", "width:1px;height:1px")}`
      : request.url === "/later" ? frame("app", "display:none;width:600px;height:400px")
      : ["display:none;width:600px;height:400px", "visibility:hidden;width:600px;height:400px", "position:absolute;left:-9999px;width:600px;height:400px", "opacity:0;width:600px;height:400px"].map(style => frame("helper", style)).join("") + Array.from({ length: 12 }, (_, i) => frame(`ad${i}`, "width:300px;height:250px")).join("")}`);
  });
  // An ad's host resolves like the app's: every *.localhost name is this computer to Chrome.
  await new Promise(resolve => fixture.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${fixture.address().port}`;
  const host = new EngineHost(() => ownedEngineConnection({ executablePath: browser.path, browserFamily: "chrome", profileStore: store, identityId: createNewtonIdentity(store, { browserFamily: "chrome" }).id, ephemeralIdentity: true }));
  host.siteNotes = new SiteNotes(notes);
  let folderReads = 0;
  const due = host.siteNotes.due.bind(host.siteNotes), readdir = fs.readdirSync;
  host.siteNotes.due = (...args) => { fs.readdirSync = (...given) => { if (given[0] === notes) folderReads++; return readdir(...given); }; try { return due(...args); } finally { fs.readdirSync = readdir; } };
  try {
    let id = 0;
    const call = async (name, args) => JSON.parse((await handleEngineMcp(host, { jsonrpc: "2.0", id: ++id, method: "tools/call", params: { name, arguments: args } }, { signal: new AbortController().signal })).result.content.at(-1).text);
    const start = async page => {
      const started = await call("browser.session.start", { url: `${url}${page}` }), { sessionId } = started, executor = host.executors.get(sessionId), told = [started];
      const look = async () => { told.push(await call("browser.observe", { sessionId })); return told.at(-1); };
      const evaluate = expression => executor.send(executor.directory.binding(executor.bindPage(), 1), "Runtime.evaluate", { expression });
      return { told, look, evaluate, executor, sessionId, apps: () => told.map(answer => answer.appNote).filter(Boolean) };
    };
    const until = async (condition, what) => { for (const end = Date.now() + 8_000; Date.now() < end;) { if (await condition()) return; await new Promise(resolve => setTimeout(resolve, 50)); } assert.fail(what); };

    const app = await start("/app");
    await until(async () => (await app.look(), app.apps().length), "the app's note came");
    assert.deepEqual(app.told[0].siteNote, { site: "127.0.0.1", note: "Admin note" }, "the page's own note comes as before");
    for (let index = 0; index < 4; index++) await app.look();
    assert.deepEqual(app.apps(), [{ site: "app.localhost", note: "App note" }], "once, and never the tiny helper's");

    await host.stop(app.sessionId);

    // Hidden, moved out of sight and see-through frames, and a dozen ads.
    const ads = await start("/ads");
    await until(() => ads.executor.embeddedHosts().size === 13, "every frame loaded");
    folderReads = 0;
    for (let index = 0; index < 4; index++) await ads.look();
    assert.deepEqual(ads.apps(), []);
    const asked = []; const send = ads.executor.send.bind(ads.executor);
    ads.executor.send = (binding, method, params) => { asked.push(method); return send(binding, method, params); };
    const before = folderReads;
    await host.siteNote(ads.sessionId); await host.siteNote(ads.sessionId); await host.siteNote(ads.sessionId);
    assert.ok(asked.length <= 16, `hidden helpers are asked about ever more rarely: ${asked.length}`);
    assert.ok(before <= 4 && folderReads - before <= 3, `the folder is looked at once a call at most: ${folderReads}`);

    await host.stop(ads.sessionId);

    // An app frame that is there from the start and shown later.
    const later = await start("/later");
    await until(() => later.executor.embeddedHosts().size === 1, "the frame loaded");
    await later.look();
    assert.deepEqual(later.apps(), []);
    await later.evaluate("document.querySelector('iframe').style.display='block'");
    await until(async () => (await later.look(), later.apps().length), "the note came once it showed");
  } finally {
    fs.readdirSync = readdir;
    await host.close();
    fixture.closeAllConnections(); await new Promise(resolve => fixture.close(resolve));
    root.remove();
  }
});
