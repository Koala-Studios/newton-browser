import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { PassThrough } from "node:stream";
import test from "node:test";

import { temporaryRoot } from "../scripts/prototypes/support.mjs";
import { startNewtonBrowserMcpServer } from "../apps/mcp-server/src/mcp-server.ts";
import { installedSince, recordInstalledVersion } from "../apps/mcp-server/src/installed-version.ts";

// Clients keep a server for days, so an installed fix reached almost none of them.
function installed(root, version, code) {
  const directory = path.join(root, `package-${version}`, "dist");
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, "..", "package.json"), JSON.stringify({ name: "newton-browser", version, type: "module" }), { mode: 0o644 });
  const entry = path.join(directory, "index.js");
  fs.writeFileSync(entry, code, { mode: 0o644 });
  return entry;
}
const NEXT = version => `export const openBrowserConnection = client => ({
  async handle(request) { return { jsonrpc: "2.0", id: request.id, result: { from: ${JSON.stringify(version)}, client } }; },
  busy: () => globalThis.newtonTestBusy === true, client: () => client, async close() { globalThis.newtonTestClosed = ${JSON.stringify(version)}; } });`;

test("a running server takes up a version installed since, only as a session starts with none open", async t => {
  const temp = temporaryRoot("installed-version"), before = process.env.NEWTON_BROWSER_CONFIG_DIR;
  process.env.NEWTON_BROWSER_CONFIG_DIR = path.join(temp.root, "config");
  let open = 0, closed = 0;
  const host = { get busy() { return open > 0; }, async stopAll() {}, async close() { closed++; }, list: () => [], onCall: undefined,
    async start() { open++; return { sessionId: "own" }; } };
  const readable = new PassThrough(), writable = new PassThrough(), replies = readline.createInterface({ input: writable })[Symbol.asyncIterator]();
  const served = startNewtonBrowserMcpServer({ host, readable, writable });
  let id = 0;
  const call = async (method, params) => { readable.write(`${JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params })}\n`); return JSON.parse((await replies.next()).value); };
  const tool = (name, args = {}) => call("tools/call", { name, arguments: args });
  t.after(async () => { readable.end(); await served; if (before === undefined) delete process.env.NEWTON_BROWSER_CONFIG_DIR; else process.env.NEWTON_BROWSER_CONFIG_DIR = before; delete globalThis.newtonTestBusy; temp.remove(); });
  await call("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "client", version: "1" } });

  recordInstalledVersion({ entry: installed(temp.root, "9.0.0", NEXT("9.0.0")), version: "9.0.0" });
  open = 1;
  assert.equal((await tool("browser.session.start", { mode: "owned" })).result.from, undefined, "a session is open: this version goes on");
  open = 0;
  assert.equal((await tool("browser.sessions.list")).result.from, undefined, "only a session start changes the version");
  const moved = await tool("browser.session.start", { mode: "owned" });
  assert.deepEqual(moved.result, { from: "9.0.0", client: { classic: true, clientName: "client" } });
  assert.equal(closed, 1);
  assert.equal((await tool("browser.sessions.list")).result.from, "9.0.0", "later calls go to it too");

  // One that does not load leaves the version in use, and so does one while a session is open.
  await new Promise(resolve => setTimeout(resolve, 5));
  recordInstalledVersion({ entry: installed(temp.root, "9.1.0", "throw new Error('broken build');"), version: "9.1.0" });
  assert.equal((await tool("browser_session_start", { mode: "owned" })).result.from, "9.0.0");
  await new Promise(resolve => setTimeout(resolve, 5));
  recordInstalledVersion({ entry: installed(temp.root, "9.2.0", NEXT("9.2.0")), version: "9.2.0" });
  globalThis.newtonTestBusy = true;
  assert.equal((await tool("browser_session_start", { mode: "owned" })).result.from, "9.0.0");
  globalThis.newtonTestBusy = false;
  assert.equal((await tool("browser_session_start", { mode: "owned" })).result.from, "9.2.0");
  assert.equal(globalThis.newtonTestClosed, "9.0.0");
});

test("only a whole newton-browser package of this user's, installed since, counts", () => {
  const temp = temporaryRoot("installed-record"), config = path.join(temp.root, "config");
  try {
    assert.equal(installedSince(0, config), undefined);
    const entry = installed(temp.root, "9.0.0", "");
    recordInstalledVersion({ entry, version: "9.0.0" }, config);
    assert.equal(installedSince(0, config)?.version, "9.0.0");
    assert.equal(installedSince(Date.now() + 1000, config), undefined, "it was there before this server started");
    recordInstalledVersion({ entry, version: "9.0.1" }, config);
    assert.equal(installedSince(0, config), undefined, "the package there is another version");
    recordInstalledVersion({ entry, version: "9.0.0" }, config);
    if (process.getuid) { fs.chmodSync(entry, 0o666); assert.equal(installedSince(0, config), undefined, "others can write it"); }
  } finally { temp.remove(); }
});
