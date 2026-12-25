import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { temporaryRoot } from "../../scripts/prototypes/support.mjs";
import { discoverBrowserExecutable } from "../../apps/mcp-server/src/browser-runtime/browser-discovery.ts";
import { createNewtonIdentity, openProfileStore } from "../../apps/mcp-server/src/browser-runtime/profile-store.ts";
import { EngineHost, ownedEngineConnection } from "../../apps/mcp-server/src/browser-runtime/engine-host.ts";
import { createBrowserEngine } from "../../apps/mcp-server/src/embedding.ts";
import { handleEngineMcp } from "../../apps/mcp-server/src/engine-mcp.ts";

// Dec 25: a worker had to try curl to learn that a site was down, not its address wrong.
test("an address that does not load is refused with the browser's own reason", { timeout: 60_000 }, async () => {
  const temp = temporaryRoot("address-not-loaded"), store = openProfileStore(`${temp.root}/identities`);
  const server = http.createServer((_req, res) => { res.setHeader("content-type", "text/html"); res.end("<!doctype html><title>Up</title>"); });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const up = `http://127.0.0.1:${server.address().port}/`, gone = http.createServer();
  await new Promise(resolve => gone.listen(0, "127.0.0.1", resolve));
  const down = `http://127.0.0.1:${gone.address().port}/`;
  await new Promise(resolve => gone.close(resolve));
  const host = new EngineHost(async () => ownedEngineConnection({ executablePath: discoverBrowserExecutable({ family: "chrome" }).path, browserFamily: "chrome", profileStore: store, identityId: createNewtonIdentity(store, { browserFamily: "chrome" }).id, ephemeralIdentity: true }));
  const embedded = createBrowserEngine({ configDirectory: `${temp.root}/embedded` });
  let id = 0;
  const call = async (name, args) => JSON.parse((await handleEngineMcp(host, { jsonrpc: "2.0", id: ++id, method: "tools/call", params: { name, arguments: args } }, { signal: new AbortController().signal })).result.content.at(-1).text);
  try {
    const refused = await call("browser.session.start", { url: down });
    assert.equal(refused.errorCode, "navigation_failed");
    assert.match(refused.detail, /ERR_CONNECTION_REFUSED/u);
    const answer = await embedded.start({ url: down });
    assert.equal(answer.isError, true);
    assert.match(JSON.parse(answer.content[0].text).detail, /ERR_CONNECTION_REFUSED/u, "an embedding host is told too");
    const { sessionId } = await call("browser.session.start", { url: up });
    const moved = await call("browser.act", { sessionId, command: { commandId: 1, action: { kind: "navigate", url: down }, observe: "none" } });
    assert.match(moved.detail, /ERR_CONNECTION_REFUSED/u);
  } finally { await embedded.close(); await host.close(); server.closeAllConnections(); server.close(); temp.remove(); }
});
