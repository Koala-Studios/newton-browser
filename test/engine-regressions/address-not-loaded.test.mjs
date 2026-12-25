import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { temporaryRoot } from "../../scripts/prototypes/support.mjs";
import { discoverBrowserExecutable } from "../../apps/mcp-server/src/browser-runtime/browser-discovery.ts";
import { createNewtonIdentity, openProfileStore } from "../../apps/mcp-server/src/browser-runtime/profile-store.ts";
import { EngineHost, ownedEngineConnection } from "../../apps/mcp-server/src/browser-runtime/engine-host.ts";
import { createBrowserEngine } from "../../apps/mcp-server/src/embedding.ts";
import { handleEngineMcp } from "../../apps/mcp-server/src/engine-mcp.ts";
import { startEgressProxy } from "../../apps/mcp-server/src/browser-runtime/egress-proxy.ts";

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

// As a hosted deployment runs it: the browser is only told that a tunnel failed.
test('a site the proxy does not reach is refused with its own reason, over http and https', { timeout: 60_000 }, async () => {
  const temp = temporaryRoot('egress-why'), store = openProfileStore(`${temp.root}/identities`);
  const site = http.createServer((_request, response) => { response.setHeader('content-type', 'text/html'); response.end('<!doctype html><title>Up</title>'); });
  await new Promise(resolve => site.listen(0, '127.0.0.1', resolve));
  const up = site.address().port, gone = http.createServer();
  await new Promise(resolve => gone.listen(0, '127.0.0.1', resolve));
  const down = gone.address().port;
  await new Promise(resolve => gone.close(resolve));
  const proxy = await startEgressProxy({ resolve: async name => { if (name === 'site.test') return ['127.0.0.1']; if (name === 'inside.test') return ['10.0.0.5']; throw new Error('ENOTFOUND'); }, allow: address => address === '127.0.0.1' });
  const host = new EngineHost(async () => ({ ...await ownedEngineConnection({ executablePath: discoverBrowserExecutable({ family: 'chrome' }).path, browserFamily: 'chrome', profileStore: store,
    identityId: createNewtonIdentity(store, { browserFamily: 'chrome' }).id, ephemeralIdentity: true, proxyServer: proxy.proxyServer }), whyNotLoaded: proxy.why }));
  // As a hosted deployment runs it. A name under .invalid never exists.
  const hosted = createBrowserEngine({ configDirectory: `${temp.root}/hosted`, env: { ...process.env, NEWTON_BROWSER_EGRESS: 'public' } });
  let id = 0;
  const call = async (name, args) => JSON.parse((await handleEngineMcp(host, { jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name, arguments: args } }, { signal: new AbortController().signal })).result.content.at(-1).text);
  try {
    const { sessionId } = await call('browser.session.start', { url: `http://site.test:${up}/` });
    let commandId = 0;
    const visit = async url => { const receipt = await call('browser.act', { sessionId, command: { commandId: ++commandId, action: { kind: 'navigate', url }, observe: 'none' } }); return `${receipt.errorCode}: ${receipt.detail}`; };
    for (const scheme of ['https', 'http']) {
      assert.match(await visit(`${scheme}://no-such-name.test/`), /navigation_failed: .*ERR_NAME_NOT_RESOLVED/u, scheme);
      assert.match(await visit(`${scheme}://site.test:${down}/`), /navigation_failed: .*ERR_CONNECTION_REFUSED/u, scheme);
      assert.match(await visit(`${scheme}://inside.test/`), /navigation_failed: .*does not exist, or is not on the public internet/u, scheme);
      assert.match(await visit(`${scheme}://10.1.2.3/`), /navigation_failed: Not opened: this browser reaches only the public internet\./u, scheme);
    }
    const answer = await hosted.start({ url: 'https://no-such-name.invalid/' });
    assert.match(JSON.parse(answer.content[0].text).detail, /ERR_NAME_NOT_RESOLVED/u);
    // Once it answers, an old reason is not told again.
    assert.equal(proxy.why(`http://site.test:${up}/`), undefined);
  } finally { await hosted.close(); await host.close(); await proxy.close(); site.closeAllConnections(); site.close(); temp.remove(); }
});
