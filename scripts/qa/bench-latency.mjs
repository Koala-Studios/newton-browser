// Development-only latency benchmark: wall time, CDP round trips and engine-only time per call, on the source engine.
// Usage: node --experimental-strip-types scripts/qa/bench-latency.mjs [--live] [--runs N] [--out file]
import http from 'node:http';
import { writeFileSync } from 'node:fs';
import { temporaryRoot } from '../prototypes/support.mjs';
import { discoverBrowserExecutable } from '../../apps/mcp-server/src/browser-runtime/browser-discovery.ts';
import { createNewtonIdentity, openProfileStore } from '../../apps/mcp-server/src/browser-runtime/profile-store.ts';
import { ownedEngineConnection } from '../../apps/mcp-server/src/browser-runtime/engine-host.ts';
import { PageExecutor } from '../../packages/driver/src/page-executor.ts';
import { SessionEngine } from '../../packages/driver/src/session-engine.ts';

const arg = name => { const i = process.argv.indexOf(name); return i < 0 ? undefined : process.argv[i + 1]; };
const runs = Number(arg('--runs') ?? 5), live = process.argv.includes('--live');
const rows = n => Array.from({ length: n }, (_, i) => `<tr><td>Order ${i}</td><td><button aria-label=""><svg width=10 height=10></svg></button></td><td><a href="/o/${i}">Open order ${i}</a></td></tr>`).join('');
const pages = {
  '/form': `<title>Form</title><h1>Form</h1>${Array.from({ length: 12 }, (_, i) => `<label>Field ${i}<input name=f${i}></label>`).join('<br>')}<button onclick="out.textContent='Saved'">Save</button><p id=out></p>`,
  '/admin': `<title>Admin</title><nav>${Array.from({ length: 40 }, (_, i) => `<a href="/n/${i}">Nav item ${i}</a>`).join(' ')}</nav><label>Search<input id=q></label><button>Save</button>${Array.from({ length: 24 }, (_, i) => `<div style="cursor:pointer" onclick="1">Card number ${i}</div>`).join('')}<table>${rows(150)}</table>`,
  '/frames': `<title>Frames</title><button>Top</button>${Array.from({ length: 8 }, (_, i) => `<iframe width=300 height=80 src="http://127.0.0.1:PORT/form?${i}"></iframe>`).join('')}`,
};
const server = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end((pages[new URL(q.url, 'http://x').pathname] ?? '<title>x</title>ok').replaceAll('PORT', String(server.address().port))); });
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://localhost:${server.address().port}`;
const temp = temporaryRoot('bench'); let executor; const samples = [];
let trace;
try {
  const store = openProfileStore(`${temp.root}/identities`), identity = createNewtonIdentity(store, { browserFamily: 'chrome' });
  const t0 = performance.now();
  const connection = await ownedEngineConnection({ executablePath: discoverBrowserExecutable({ family: 'chrome' }).path, browserFamily: 'chrome', profileStore: store, identityId: identity.id, ephemeralIdentity: true });
  const original = connection.wire.send.bind(connection.wire);
  connection.wire.send = async (method, params, route) => {
    const t = trace; if (!t) return original(method, params, route);
    const now = performance.now(); if (t.open++ === 0) t.busyFrom = now; t.calls++; t.by[method] = (t.by[method] ?? 0) + 1;
    try { return await original(method, params, route); }
    finally { const end = performance.now(); t.ms[method] = (t.ms[method] ?? 0) + end - now; if (--t.open === 0) t.wire += end - t.busyFrom; }
  };
  executor = new PageExecutor(connection); await executor.start(base + '/form');
  samples.push({ page: 'start', op: 'browser_start', ms: performance.now() - t0 });
  const engine = new SessionEngine('bench', executor); let id = 0;
  const measure = async (page, op, run) => {
    trace = { open: 0, calls: 0, wire: 0, by: {}, ms: {} }; const at = performance.now(); let result, error;
    try { result = await run(); } catch (e) { error = e.code ?? String(e); }
    const ms = performance.now() - at, t = trace; trace = undefined;
    samples.push({ page, op, ms, calls: t.calls, wire: t.wire, engine: ms - t.wire, by: t.by, methodMs: t.ms, nodes: (result?.observation ?? result)?.nodes?.length, bytes: Buffer.byteLength(JSON.stringify(result ?? {})), outcome: error ?? result?.errorCode ?? result?.reason ?? result?.state });
    return result;
  };
  const act = (page, op, action, extra = {}) => measure(page, op, () => engine.submit({ commandId: ++id, action, timeoutMs: 10000, maxBytes: 8192, ...extra }));
  const reads = async page => {
    await measure(page, 'observe', () => engine.observe({ mode: 'controls', maxBytes: 8192 }));
    await measure(page, 'observe_64k', () => engine.observe({ mode: 'controls', maxBytes: 65536 }));
    await measure(page, 'document', () => engine.observe({ mode: 'document', maxBytes: 8192 }));
    await measure(page, 'screenshot', () => engine.screenshot({}));
  };
  const byName = (role, name) => ({ kind: 'semantic', role, name, exact: true });
  for (let i = 0; i < runs; i++) {
    await act('form', 'navigate', { kind: 'navigate', url: base + '/form' });
    await reads('form');
    await act('form', 'fill', { kind: 'fill', target: byName('textbox', 'Field 3'), value: 'hello' });
    await act('form', 'fill_no_observe', { kind: 'fill', target: byName('textbox', 'Field 4'), value: 'hello' }, { observe: 'none' });
    await act('form', 'click', { kind: 'click', target: byName('button', 'Save') });
    await act('form', 'click_wait', { kind: 'click', target: byName('button', 'Save'), waitFor: { text: 'Saved' } });
    await act('form', 'sequence_6_fills_click', { kind: 'sequence', steps: [...Array.from({ length: 6 }, (_, n) => ({ kind: 'fill', target: byName('textbox', `Field ${n}`), value: `v${n}` })), { kind: 'click', target: byName('button', 'Save') }] });
    await act('form', 'scroll', { kind: 'scroll', x: 0, y: 200 });
    await act('admin', 'navigate', { kind: 'navigate', url: base + '/admin' });
    await reads('admin');
    await act('admin', 'click', { kind: 'click', target: byName('button', 'Save') });
    await act('frames', 'navigate', { kind: 'navigate', url: base + '/frames' });
    await reads('frames');
    await act('frames', 'click', { kind: 'click', target: byName('button', 'Top') });
  }
  if (live) for (const [name, url] of [['wikipedia', 'https://en.wikipedia.org/wiki/Ada_Lovelace'], ['github', 'https://github.com/microsoft/vscode/issues'], ['mdn', 'https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe'], ['store', 'https://www.allbirds.com/']]) {
    await act(name, 'navigate', { kind: 'navigate', url }, { timeoutMs: 20000 });
    await new Promise(r => setTimeout(r, 1500));
    for (let i = 0; i < 2; i++) await reads(name);
    await act(name, 'scroll', { kind: 'scroll', x: 0, y: 600 });
  }
} finally { await executor?.close(); temp.remove(); server.close(); }
const med = v => { const s = v.filter(Number.isFinite).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : NaN; };
const groups = Map.groupBy(samples, s => `${s.page}.${s.op}`);
console.log(['call', 'n', 'ms', 'cdp', 'wireMs', 'engineMs', 'nodes', 'bytes', 'outcome'].join('\t'));
for (const [key, list] of groups) console.log([key.padEnd(30), list.length, med(list.map(s => s.ms)).toFixed(0), med(list.map(s => s.calls)), med(list.map(s => s.wire)).toFixed(0), med(list.map(s => s.engine)).toFixed(0), med(list.map(s => s.nodes ?? NaN)), med(list.map(s => s.bytes)), [...new Set(list.map(s => s.outcome))].join(',')].join('\t'));
if (arg('--out')) writeFileSync(arg('--out'), JSON.stringify(samples));
process.exit(0);
