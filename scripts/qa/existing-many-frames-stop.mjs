// Live check, existing mode: a session in a tab of its own on a page with more than 128 cross-site frames runs a watch
// on a ticking clock, then stops. The stop must succeed and close the tab (Dec 3: time.is left cleanup_uncertain and its
// tab open on 0.7.45). Pages: a local fixture with 160 cross-site frames, and NEWTON_QA_LIVE_URL (for example
// https://time.is/UTC) when set. Uses the packed artifact of this checkout, as verify-tab-foundation does.
//   node --experimental-strip-types scripts/qa/existing-many-frames-stop.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import { spawn, fork, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';

if (process.argv[2] === 'client') {
  // One MCP host process, like an agent's: start in a new tab, watch the clock, stop.
  const [, , , advertisement, instanceId] = process.argv;
  const { createDefaultEngineHost, handleMcpMessage } = await import(process.env.NEWTON_ENGINE_CANDIDATE_ENTRY);
  const host = createDefaultEngineHost({ ...process.env, NEWTON_BROWSER_CONFIG_DIR: process.env.NEWTON_TAB_QA_CONFIG_ROOT, NEWTON_BROWSER_NATIVE_ADVERTISEMENT: undefined });
  let id = 0;
  const call = async (name, args) => {
    const result = await handleMcpMessage(host, { jsonrpc: '2.0', id: ++id, method: 'tools/call', params: {
      _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientCapabilities': {} }, name, arguments: args } });
    const text = result.result?.content?.find(block => block.type === 'text')?.text;
    return { isError: Boolean(result.error || result.result?.isError), value: text ? JSON.parse(text) : result };
  };
  process.on('message', async ({ url, scope, type }) => {
    if (type === 'counted') return;
    try {
      const discovered = (await call('browser.existing.discover', {})).value;
      const started = await call('browser.session.start', { mode: 'existing', connectionId: discovered.connectionId, target: { kind: 'new_tab', instanceId, url } });
      if (started.isError) throw new Error(JSON.stringify({ failure: 'start', started }));
      const sessionId = started.value.sessionId, tabId = Number(started.value.page.pageId.slice(4));
      // Let the ads (or the fixture's frames) attach before and during the watch.
      await new Promise(resolve => setTimeout(resolve, 8000));
      const watch = await call('browser.watch', { sessionId, action: 'start', scope });
      const waited = watch.isError ? undefined : await call('browser.watch', { sessionId, action: 'wait', watchId: watch.value.watchId ?? watch.value.watch?.watchId, timeoutMs: 15000 });
      const stoppedWatch = watch.isError ? undefined : await call('browser.watch', { sessionId, action: 'stop', watchId: watch.value.watchId ?? watch.value.watch?.watchId });
      const pages = await call('browser.pages.list', { sessionId });
      const counted = new Promise(resolve => process.once('message', resolve)); process.send({ type: 'count' }); const { frames } = await counted;
      const stop = await call('browser.session.stop', { sessionId });
      const sessions = await call('browser.sessions.list', {});
      const after = (await call('browser.existing.discover', {})).value;
      process.send({ type: 'done', tabId, framesBeforeStop: frames, watch, waited, stoppedWatch, pagesError: pages.isError, stop, sessions: sessions.value, tabAfter: after.tabs?.find(tab => tab.tabId === tabId) ?? null });
    } catch (error) { process.send({ type: 'error', message: error.message }); }
  });
  process.send({ type: 'ready' });
} else {
  const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const { launchChromium } = await import(pathToFileURL(path.join(ROOT, 'apps/mcp-server/src/browser-runtime/chromium-process.ts')).href);
  const { temporaryRoot, pageConnection, navigate, deadline } = await import(pathToFileURL(path.join(ROOT, 'scripts/prototypes/support.mjs')).href);
  const version = JSON.parse(await fs.readFile(path.join(ROOT, 'apps/mcp-server/package.json'), 'utf8')).version;
  const temp = temporaryRoot('many-frames-stop');
  const packed = path.join(temp.root, 'packed'); await fs.mkdir(packed);
  await promisify(execFile)('tar', ['-xf', path.join(ROOT, `artifacts/newton-browser-${version}.tgz`), '-C', packed]);
  const { unregisterNativeLocal } = await import(pathToFileURL(path.join(ROOT, 'apps/mcp-server/src/native-install.ts')).href);
  const candidate = pathToFileURL(path.join(packed, 'package/dist/embedding.js')).href;
  const cli = path.join(packed, 'package/dist/index.js');
  const isolatedHome = path.join(temp.root, 'home');
  const userConfig = process.platform === 'darwin' ? path.join(isolatedHome, 'Library', 'Application Support') : path.join(isolatedHome, '.config');
  await fs.mkdir(userConfig, { recursive: true, mode: 0o700 });
  const homeEnv = { HOME: isolatedHome, XDG_CONFIG_HOME: undefined };
  const qaBrowserArgs = ['--enable-unsafe-extension-debugging', '--disable-features=DisableLoadExtensionCommandLineSwitch'];
  const cliCall = async (...args) => JSON.parse((await promisify(execFile)(process.execPath, [cli, 'adapter', ...args], { env: { ...process.env, ...homeEnv, NEWTON_BROWSER_CONFIG_DIR: temp.root } })).stdout);
  const executable = async () => {
    if (process.env.NEWTON_BROWSER_PROTOTYPE_EXECUTABLE) return process.env.NEWTON_BROWSER_PROTOTYPE_EXECUTABLE;
    const cache = path.join(process.env.HOME, '.cache/ms-playwright');
    const builds = (await fs.readdir(cache)).filter(name => /^chromium-\d+$/.test(name)).sort((a, b) => Number(b.slice(9)) - Number(a.slice(9)));
    return path.join(cache, builds[0], 'chrome-linux', 'chrome');
  };
  const mirror = async (...profiles) => {
    const chrome = path.join(userConfig, 'google-chrome', 'NativeMessagingHosts');
    for (const target of [path.join(userConfig, 'chromium', 'NativeMessagingHosts'), path.join(userConfig, 'google-chrome-for-testing', 'NativeMessagingHosts'), ...profiles.map(p => path.join(p, 'NativeMessagingHosts'))]) {
      await fs.mkdir(target, { recursive: true, mode: 0o700 });
      for (const name of await fs.readdir(chrome)) await fs.copyFile(path.join(chrome, name), path.join(target, name));
    }
  };
  const FRAMES = 160;
  const server = http.createServer((req, res) => {
    res.setHeader('content-type', 'text/html');
    if (req.url.startsWith('/ad')) { res.end('<p>ad</p>'); return; }
    const port = server.address().port;
    // The frames arrive after the page loads, ten at a time, as ads do.
    res.end(`<title>Many frames</title><p id="clock">0</p><script>let n=0;setInterval(()=>{document.querySelector('#clock').textContent=String(++n)},1000);
      let added=0;const timer=setInterval(()=>{for(let i=0;i<10&&added<${FRAMES};i++){const f=document.createElement('iframe');f.width=20;f.height=20;f.src='http://localhost:${port}/ad'+(added++);document.body.append(f);}if(added>=${FRAMES})clearInterval(timer);},250);</script>`);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const evidence = { date: new Date().toISOString(), version, runs: [] };
  let browser, installation, client, extensionId;
  try {
    const prepared = await cliCall('prepare'), adapter = prepared.directory; extensionId = prepared.extensionId;
    await cliCall('setup');
    installation = { root: path.join(temp.root, 'tab-adapter-native') };
    const profile = path.join(temp.root, 'profile'); await fs.mkdir(profile);
    await mirror();
    browser = await launchChromium({ executablePath: await executable(), userDataDir: profile, browserFamily: 'chrome', headless: true,
      spawn: (exe, args, options) => spawn(exe, [...args, ...qaBrowserArgs, `--load-extension=${adapter}`], { ...options, env: { ...(options?.env ?? process.env), ...homeEnv } }) });
    await mirror(profile);
    const transport = browser.transport;
    const dev = await pageConnection(transport, (await transport.send('Target.createTarget', { url: 'about:blank' })).targetId);
    await navigate(dev, 'chrome://extensions/');
    const ax = await dev.send('Accessibility.getFullAXTree');
    const toggle = ax.nodes.find(node => node.name?.value === 'Developer mode' && node.backendDOMNodeId && ['switch', 'button', 'checkbox'].includes(node.role?.value));
    if (toggle && !toggle.properties?.some(p => ['checked', 'pressed'].includes(p.name) && p.value?.value === 'true')) {
      const { model } = await dev.send('DOM.getBoxModel', { backendNodeId: toggle.backendDOMNodeId });
      const x = (model.border[0] + model.border[4]) / 2, y = (model.border[1] + model.border[5]) / 2;
      await dev.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
      await dev.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    }
    const control = await pageConnection(transport, (await transport.send('Target.createTarget', { url: 'about:blank' })).targetId);
    await navigate(control, `chrome-extension://${extensionId}/setup.html`);
    const hello = (await deadline(control.send('Runtime.evaluate', { expression: "chrome.runtime.sendMessage({type:'status'})", awaitPromise: true, returnByValue: true }), 'bootstrap_status')).result?.value;
    assert.ok(hello?.epoch, 'adapter_not_ready');
    const files = await fs.readdir(path.join(installation.root, 'connections'));
    const advertisement = path.join(installation.root, 'connections', files[0]);
    client = fork(fileURLToPath(import.meta.url), ['client', advertisement, hello.epoch], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'], env: { ...process.env, NEWTON_ENGINE_CANDIDATE_ENTRY: candidate, NEWTON_TAB_QA_CONFIG_ROOT: temp.root } });
    const next = () => new Promise(resolve => client.once('message', resolve));
    assert.equal((await next()).type, 'ready');
    const pages = [{ url: `http://127.0.0.1:${server.address().port}/`, scope: { kind: 'selector', selector: '#clock' } }];
    if (process.env.NEWTON_QA_LIVE_URL) pages.push({ url: process.env.NEWTON_QA_LIVE_URL, scope: { kind: 'selector', selector: '#clock' } });
    for (const page of pages) {
      const counter = async message => { if (message.type !== 'count') return; client.send({ type: 'counted', frames: (await transport.send('Target.getTargets')).targetInfos.filter(target => target.type === 'iframe').length }); };
      client.on('message', counter);
      const done = new Promise(resolve => { const receive = message => { if (message.type === 'done' || message.type === 'error') { client.off('message', receive); resolve(message); } }; client.on('message', receive); });
      client.send(page); const result = await done; client.off('message', counter);
      const frames = (await transport.send('Target.getTargets')).targetInfos.filter(target => target.type === 'iframe').length;
      const openTabs = (await transport.send('Target.getTargets')).targetInfos.filter(target => target.type === 'page' && target.url.startsWith(page.url.replace(/\/$/, ''))).length;
      const run = { url: page.url, result, iframeTargetsAfterStop: frames, tabsStillOpen: openTabs };
      evidence.runs.push(run);
      console.error(JSON.stringify({ url: page.url, framesBeforeStop: result.framesBeforeStop, error: result.message, stop: result.stop, waited: result.waited?.value?.watch?.state ?? result.waited?.value?.state, tabAfter: result.tabAfter, tabsStillOpen: openTabs, sessions: result.sessions }));
    }
    evidence.pass = evidence.runs.every(run => run.result.type === 'done' && !run.result.stop.isError && run.tabsStillOpen === 0 && run.result.tabAfter === null);
  } catch (error) { evidence.failure = error.message; }
  finally {
    if (client?.connected) client.kill();
    if (browser) await browser.close().catch(() => undefined);
    if (installation) { const previous = process.env.HOME; process.env.HOME = isolatedHome; try { await unregisterNativeLocal(installation.root, extensionId); } catch { /* best effort */ } finally { process.env.HOME = previous; } }
    await new Promise(resolve => server.close(resolve));
    temp.remove();
  }
  console.log(JSON.stringify({ pass: evidence.pass, failure: evidence.failure, version, runs: evidence.runs.map(run => ({ url: run.url, framesBeforeStop: run.result.framesBeforeStop, waited: run.result.waited?.value?.watch?.state ?? run.result.waited?.value?.state, stop: run.result.stop, tabsStillOpen: run.tabsStillOpen, tabAfter: run.result.tabAfter, error: run.result.message })) }));
  process.exit(evidence.pass ? 0 : 1);
}
