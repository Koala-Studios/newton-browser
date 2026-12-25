import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { temporaryRoot } from "../../scripts/prototypes/support.mjs";
import { discoverBrowserExecutable } from "../../apps/mcp-server/src/browser-runtime/browser-discovery.ts";
import { createNewtonIdentity, openProfileStore } from "../../apps/mcp-server/src/browser-runtime/profile-store.ts";
import { EngineHost, ownedEngineConnection } from "../../apps/mcp-server/src/browser-runtime/engine-host.ts";

// Dec 25: a stop asked Chrome to quit and waited for it: 3.5 to 5.4 s on a busy computer, and what a page saves on
// leaving was lost all the same.
test("stopping a private browser lets its page save, then ends it without a trace", { timeout: 60_000 }, async () => {
  const temp = temporaryRoot("session-stop"), saved = [];
  const server = http.createServer((req, res) => {
    if (req.method === "POST") { saved.push(req.url); res.end(); return; }
    res.setHeader("content-type", "text/html");
    res.end("<!doctype html><title>Draft</title><script>addEventListener('pagehide',()=>navigator.sendBeacon('/saved','x'))</script>");
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const store = openProfileStore(`${temp.root}/identities`);
  let identity, socket;
  const host = new EngineHost(async () => {
    identity = createNewtonIdentity(store, { browserFamily: "chrome" });
    return ownedEngineConnection({ executablePath: discoverBrowserExecutable({ family: "chrome" }).path, browserFamily: "chrome", profileStore: store, identityId: identity.id, ephemeralIdentity: true });
  });
  try {
    const { sessionId } = await host.start({ url: `http://127.0.0.1:${server.address().port}/` });
    if (process.platform !== "win32") socket = path.dirname(fs.readlinkSync(path.join(store.root, identity.id, "SingletonSocket")));
    await host.stop(sessionId);
    assert.deepEqual(saved, ["/saved"]);
    assert.equal(fs.existsSync(path.join(store.root, identity.id)), false, "its profile is gone");
    if (socket) assert.equal(fs.existsSync(socket), false, "and so is its folder among the temporary files");
  } finally { await host.close(); server.closeAllConnections(); server.close(); temp.remove(); }
});
