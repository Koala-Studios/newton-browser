// Live check, existing mode, with the packed add-on and native host of this checkout in a private Chromium: what happens
// to a session's tab when its client is killed, when its client closes, when Chrome's native host dies, and when nobody
// uses it. And what a form does whose fields each open another extension's menu, as a password manager's do. Nothing of the operator's browser is touched.
//   node --experimental-strip-types scripts/qa/existing-leftover-sessions.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import readline from 'node:readline';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const from = file => import(pathToFileURL(path.join(ROOT, file)).href);
const { launchChromium } = await from('apps/mcp-server/src/browser-runtime/chromium-process.ts');
const { temporaryRoot, pageConnection, navigate, deadline } = await from('scripts/prototypes/support.mjs');
const version = JSON.parse(await fs.readFile(path.join(ROOT, 'apps/mcp-server/package.json'), 'utf8')).version;
const temp = temporaryRoot('leftover-sessions'), packed = path.join(temp.root, 'packed');
await fs.mkdir(packed);
await promisify(execFile)('tar', ['-xf', path.join(ROOT, `artifacts/newton-browser-${version}.tgz`), '-C', packed]);
const dist = path.join(packed, 'package/dist'), cli = path.join(dist, 'index.js');
const { unregisterNativeLocal } = await from('apps/mcp-server/src/native-install.ts');
const mac = process.platform === 'darwin', home = path.join(temp.root, 'home');
const userConfig = mac ? path.join(home, 'Library', 'Application Support') : path.join(home, '.config');
await fs.mkdir(userConfig, { recursive: true, mode: 0o700 });
const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: undefined, NEWTON_BROWSER_CONFIG_DIR: temp.root };
const flags = ['--enable-unsafe-extension-debugging', '--disable-features=DisableLoadExtensionCommandLineSwitch', ...(mac ? ['--use-mock-keychain'] : [])];
const adapterCli = async operation => JSON.parse((await promisify(execFile)(process.execPath, [cli, 'adapter', operation], { env })).stdout);
async function executable() {
  if (process.env.NEWTON_BROWSER_PROTOTYPE_EXECUTABLE) return process.env.NEWTON_BROWSER_PROTOTYPE_EXECUTABLE;
  const cache = mac ? path.join(process.env.HOME, 'Library/Caches/ms-playwright') : path.join(process.env.HOME, '.cache/ms-playwright');
  const build = path.join(cache, (await fs.readdir(cache)).filter(name => /^chromium-\d+$/.test(name)).sort((a, b) => Number(b.slice(9)) - Number(a.slice(9)))[0]);
  if (!mac) return path.join(build, 'chrome-linux', 'chrome');
  const folder = path.join(build, (await fs.readdir(build)).find(name => name.startsWith('chrome-mac')));
  const app = (await fs.readdir(folder)).find(name => name.endsWith('.app'));
  return path.join(folder, app, 'Contents/MacOS', app.slice(0, -4));
}
async function mirror(profile) {
  const hosts = 'NativeMessagingHosts', chrome = path.join(userConfig, mac ? 'Google/Chrome' : 'google-chrome', hosts);
  for (const target of [...(mac ? ['Chromium', 'Google/Chrome for Testing'] : ['chromium', 'google-chrome-for-testing']).map(name => path.join(userConfig, name, hosts)), ...(profile ? [path.join(profile, hosts)] : [])]) {
    await fs.mkdir(target, { recursive: true, mode: 0o700 });
    for (const name of await fs.readdir(chrome)) await fs.copyFile(path.join(chrome, name), path.join(target, name));
  }
}
/** An agent's client: the packed stdio server, or with idleMs the same host with a shorter idle limit. */
function client(idleMs) {
  const code = `const m=await import(${JSON.stringify(pathToFileURL(path.join(dist, 'embedding.js')).href)});const host=m.createDefaultEngineHost();host.idleMs=${idleMs};
    const lines=(await import('node:readline')).createInterface({input:process.stdin});lines.on('line',async line=>{const message=JSON.parse(line);const reply=message.method==='initialize'?{jsonrpc:'2.0',id:message.id,result:{}}:await m.handleMcpMessage(host,{...message,params:{...message.params,_meta:{'io.modelcontextprotocol/protocolVersion':'2026-07-28','io.modelcontextprotocol/clientCapabilities':{}}}});if(reply)process.stdout.write(JSON.stringify(reply)+'\\n');});lines.on('close',()=>host.close().finally(()=>process.exit()));`;
  const child = spawn(process.execPath, idleMs ? ['--input-type=module', '-e', code] : [cli], { env, stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = new Map(); let id = 0;
  readline.createInterface({ input: child.stdout }).on('line', line => { const reply = JSON.parse(line); waiting.get(reply.id)?.(reply); });
  const rpc = (method, params) => new Promise(resolve => { waiting.set(++id, resolve); child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`); });
  const call = async (name, args) => { const reply = await rpc('tools/call', { name, arguments: args }); return JSON.parse(reply.result.content.at(-1).text); };
  return { child, call, async start(url) {
    await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'qa', version: '1' } });
    const found = await call('browser.existing.discover', {});
    assert.ok(found.instanceId, JSON.stringify(found));
    const started = await call('browser.session.start', { mode: 'existing', connectionId: found.connectionId, target: { kind: 'new_tab', instanceId: found.instanceId, url } });
    assert.ok(started.sessionId, JSON.stringify(started));
    return { sessionId: started.sessionId, tab: started.page.pageId };
  } };
}
const server = http.createServer((req, res) => { res.setHeader('content-type', 'text/html'); if (req.url.startsWith('/draft')) return void res.end(`<title>${req.url}</title><input aria-label="Note"><a href="/elsewhere" target="_blank">Elsewhere</a><script>addEventListener('beforeunload', event => event.preventDefault())</script>`); res.end(`<title>${req.url}</title><input aria-label="Note"><input aria-label="Name"><button onclick="document.title='pressed'">Go</button>`); });
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
// A menu of another extension's own, opening anew at each field that gets the focus.
const menu = path.join(temp.root, 'menu');
await fs.mkdir(menu);
await fs.writeFile(path.join(menu, 'manifest.json'), JSON.stringify({ manifest_version: 3, name: 'Menu', version: '1', content_scripts: [{ matches: ['http://127.0.0.1/form*'], js: ['menu.js'] }], web_accessible_resources: [{ resources: ['menu.html'], matches: ['<all_urls>'] }] }));
await fs.writeFile(path.join(menu, 'menu.html'), 'menu');
await fs.writeFile(path.join(menu, 'menu.js'), `document.addEventListener('focusin', event => { if (event.target.tagName !== 'INPUT') return; setTimeout(() => { document.querySelector('x-menu')?.remove(); const host = document.createElement('x-menu'); host.attachShadow({ mode: 'closed' }).innerHTML = '<iframe src="' + chrome.runtime.getURL('menu.html') + '"></iframe>'; document.documentElement.append(host); }, Number(location.search.slice(1))); });`);
const base = `http://127.0.0.1:${server.address().port}`, results = {}, clients = [];
let browser, extensionId;
try {
  const prepared = await adapterCli('prepare'); extensionId = prepared.extensionId; await adapterCli('setup');
  const profile = path.join(temp.root, 'profile'); await fs.mkdir(profile); await mirror();
  browser = await launchChromium({ executablePath: await executable(), userDataDir: profile, browserFamily: 'chrome', headless: true,
    spawn: (exe, args, options) => spawn(exe, [...args, ...flags, `--load-extension=${prepared.directory},${menu}`], { ...options, env: { ...(options?.env ?? process.env), HOME: home, XDG_CONFIG_HOME: undefined } }) });
  await mirror(profile);
  const { transport } = browser, blank = async () => pageConnection(transport, (await transport.send('Target.createTarget', { url: 'about:blank' })).targetId);
  const dev = await blank(); await navigate(dev, 'chrome://extensions/');
  const toggle = (await dev.send('Accessibility.getFullAXTree')).nodes.find(node => node.name?.value === 'Developer mode' && node.backendDOMNodeId && ['switch', 'button', 'checkbox'].includes(node.role?.value));
  if (toggle && !toggle.properties?.some(p => ['checked', 'pressed'].includes(p.name) && p.value?.value === 'true')) {
    const { border } = (await dev.send('DOM.getBoxModel', { backendNodeId: toggle.backendDOMNodeId })).model, at = { x: (border[0] + border[4]) / 2, y: (border[1] + border[5]) / 2, button: 'left', clickCount: 1 };
    await dev.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...at }); await dev.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...at });
  }
  const control = await blank(); await navigate(control, `chrome-extension://${extensionId}/setup.html`);
  const hello = (await deadline(control.send('Runtime.evaluate', { expression: "chrome.runtime.sendMessage({type:'status'})", awaitPromise: true, returnByValue: true }), 'bootstrap_status')).result?.value;
  assert.ok(hello?.epoch, 'adapter_not_ready');
  const open = async where => (await transport.send('Target.getTargets')).targetInfos.filter(target => target.type === 'page' && target.url.startsWith(`${base}/${where}`)).length;
  /** Seconds until the tab is gone, or undefined. */
  const gone = async (where, ms) => { const start = performance.now(); while (performance.now() - start < ms) { if (!await open(where)) return Math.round((performance.now() - start) / 100) / 10; await new Promise(resolve => setTimeout(resolve, 100)); } return undefined; };
  const make = idleMs => { const made = client(idleMs); clients.push(made); return made; };

  // The person's window stays where it is: Chrome shows no "Leave site?" and no tab comes to the front, whether a session
  // leaves a page with unsaved text, closes it, or clicks a link that opens a tab.
  const ask = async expression => (await control.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.value;
  await ask("chrome.debugger.onEvent.addListener((source, method, params) => { if (method === 'Page.javascriptDialogOpening') (globalThis.shown ??= []).push(params.type); })");
  const front = () => ask("chrome.tabs.query({ active: true }).then(tabs => tabs.map(tab => tab.url).join())");
  const calm = make(), draft = { client: calm, ...await calm.start(`${base}/draft`) }, before = await front();
  const step = async (session, action) => { const answer = await session.client.call('browser.act', { sessionId: session.sessionId, command: { commandId: session.next = (session.next ?? 0) + 1, action } }); return answer; };
  const write = session => step(session, { kind: 'type', target: { kind: 'semantic', role: 'textbox', name: 'Note' }, value: 'draft' });
  await write(draft);
  const asked = await step(draft, { kind: 'navigate', url: `${base}/draft?2` }), accepted = await step(draft, { kind: 'dialog_accept' });
  await write(draft);
  const linked = await step(draft, { kind: 'click', target: { text: 'Elsewhere' } });
  const listed = await calm.call('browser.pages.list', { sessionId: draft.sessionId });
  const kept = before === await front();
  await calm.call('browser.session.stop', { sessionId: draft.sessionId });
  results.quiet = { asked: asked.observation?.dialog?.type, left: accepted.reason, clicked: linked.reason, pages: listed.pages?.length, frontKept: kept, shown: await ask('globalThis.shown ?? []'), draftsLeft: await open('draft') + await open('elsewhere') };
  if (process.env.QUIET_ONLY) throw new Error('quiet_only');

  // Four clients at once; the native host dies last, since that breaks every link.
  const killed = make(), closed = make(), idle = make(2500);
  const [, , quiet] = [await killed.start(`${base}/killed`), await closed.start(`${base}/closed`), await idle.start(`${base}/idle`)];
  assert.equal(await open('killed') + await open('closed') + await open('idle'), 3);
  killed.child.kill('SIGKILL'); closed.child.stdin.end();
  const [afterKill, afterClose, afterIdle] = await Promise.all([gone('killed', 35_000), gone('closed', 10_000), gone('idle', 15_000)]);
  results.clientKilled = { tabClosedAfterSeconds: afterKill }; results.clientClosed = { tabClosedAfterSeconds: afterClose };
  const act = (session, commandId, action) => session.client.call('browser.act', { sessionId: session.sessionId, command: { commandId, action } });
  const back = { client: idle, ...quiet }, go = { kind: 'click', target: { text: 'Go' } };
  const refused = await act(back, 1, go), pressed = await act(back, 1, go);
  results.unused = { tabClosedAfterSeconds: afterIdle, firstAction: refused.errorCode, thenAction: pressed.reason };

  const live = make(), session = { client: live, ...await live.start(`${base}/live`) };
  assert.equal((await act(session, 1, { kind: 'fill', target: { kind: 'semantic', role: 'textbox', name: 'Note' }, value: 'kept' })).reason, 'completed');
  const directory = path.join(temp.root, 'tab-adapter-native', 'connections');
  const advertised = (await fs.readdir(directory)).filter(name => name.endsWith('.json'));
  process.kill(JSON.parse(await fs.readFile(path.join(directory, advertised[0]), 'utf8')).pid, 'SIGKILL');
  await new Promise(resolve => setTimeout(resolve, 3000));
  const started = performance.now(), after = await act(session, 2, go);
  const note = await live.call('browser.observe', { sessionId: session.sessionId });
  results.linkDied = { nextAction: after.reason ?? after.errorCode, ms: Math.round(performance.now() - started), sameTab: note.observation?.page?.pageId === session.tab,
    draft: note.observation?.nodes?.find(node => node.name === 'Note')?.value ?? null, tabs: await open('live') };
  await new Promise(resolve => setTimeout(resolve, 22_000));
  results.linkDied.stillOpenLater = await open('live');
  results.linkDied.stop = (await live.call('browser.session.stop', { sessionId: session.sessionId })).state; results.linkDied.tabsAfterStop = await open('live');

  results.menus = {};
  for (const ms of [0, 10, 60]) {
    const form = { client: live, ...await live.start(`${base}/form?${ms}`) }, taken = performance.now();
    const steps = Array.from({ length: 12 }, (_, index) => ({ kind: 'fill', target: { kind: 'semantic', role: 'textbox', name: index % 2 ? 'Note' : 'Name' }, value: `v${index}` }));
    const filled = await act(form, 1, { kind: 'sequence', steps: [...steps, go] });
    results.menus[ms] = { reason: filled.reason, ms: Math.round(performance.now() - taken), detail: filled.detail };
    await live.call('browser.session.stop', { sessionId: form.sessionId });
  }

  // Every window closed, as after closing the last one or a restart for an update: a session gets one, and takes it along.
  const pages = async () => (await transport.send('Target.getTargets')).targetInfos.filter(target => target.type === 'page');
  for (const page of await pages()) await transport.send('Target.closeTarget', { targetId: page.targetId }).catch(() => undefined);
  await new Promise(resolve => setTimeout(resolve, 800));
  const windowless = { pages: (await pages()).length }, first = make(), one = { client: first, ...await first.start(`${base}/one`) };
  windowless.action = (await act(one, 1, go)).reason;
  const second = make(); await second.start(`${base}/two`);
  await first.call('browser.session.stop', { sessionId: one.sessionId }); windowless.afterStop = [await open('one'), await open('two')];
  second.child.stdin.end(); windowless.lastGoneAfterSeconds = await gone('two', 10_000); windowless.pagesLeft = (await pages()).length;
  results.windowless = windowless;
} catch (error) { results.failure = `${error.stack} ${error.phase ?? ''} ${error.cause ?? ''}`; }
finally {
  for (const { child } of clients) child.kill('SIGKILL');
  await browser?.close().catch(() => undefined);
  if (extensionId) { const previous = process.env.HOME; process.env.HOME = home; await unregisterNativeLocal(path.join(temp.root, 'tab-adapter-native'), extensionId).catch(() => undefined); process.env.HOME = previous; }
  server.closeAllConnections(); server.close(); temp.remove();
}
const pass = !results.failure && results.quiet.asked === 'beforeunload' && results.quiet.pages === 2 && results.quiet.frontKept && !results.quiet.shown.length && results.quiet.draftsLeft === 0 && results.clientKilled.tabClosedAfterSeconds < 30 && results.clientClosed.tabClosedAfterSeconds < 5 && results.unused.tabClosedAfterSeconds !== undefined
  && results.unused.firstAction === 'page_reopened' && results.unused.thenAction === 'completed' && results.linkDied.nextAction === 'completed' && results.linkDied.sameTab && results.linkDied.stillOpenLater === 1 && results.linkDied.tabsAfterStop === 0
  && Object.values(results.menus).every(menu => menu.reason === 'completed')
  && results.windowless.pages === 0 && results.windowless.action === 'completed' && results.windowless.afterStop.join() === '0,1' && results.windowless.pagesLeft === 0;
console.log(JSON.stringify({ version, pass, ...results }, null, 1));
process.exit(pass ? 0 : 1);
