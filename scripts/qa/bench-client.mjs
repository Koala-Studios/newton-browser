// Development-only: per-call latency through a real MCP stdio server. Usage: bench-client.mjs <dist/index.js> owned|existing [runs]
import { spawn } from 'node:child_process';
import http from 'node:http';
const [, , entry, mode = 'owned', runs = '4'] = process.argv;
const page = `<title>Bench</title><nav>${Array.from({ length: 40 }, (_, i) => `<a href="/n/${i}">Nav item ${i}</a>`).join(' ')}</nav><label>Search<input id=q></label><label>Name<input></label><button onclick="out.textContent='Saved'">Save</button><p id=out></p>${Array.from({ length: 24 }, (_, i) => `<div style="cursor:pointer" onclick="1">Card number ${i}</div>`).join('')}<table>${Array.from({ length: 150 }, (_, i) => `<tr><td>Order ${i}</td><td><button aria-label=""><svg width=10 height=10></svg></button></td><td><a href="/o/${i}">Open order ${i}</a></td></tr>`).join('')}</table>`;
const server = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(page); }); await new Promise(r => server.listen(0, '127.0.0.1', r));
const url = `http://localhost:${server.address().port}/`;
const child = spawn(process.execPath, [entry], { stdio: ['pipe', 'pipe', 'inherit'] }); const waiting = new Map(); let buffer = '', next = 0;
child.stdout.on('data', d => { buffer += d; for (let i; (i = buffer.indexOf('\n')) >= 0; buffer = buffer.slice(i + 1)) { try { const m = JSON.parse(buffer.slice(0, i)); waiting.get(m.id)?.(m); waiting.delete(m.id); } catch {} } });
const _meta = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientCapabilities': {}, 'io.modelcontextprotocol/clientInfo': { name: 'bench', version: '1' } };
const rpc = (method, params) => new Promise(r => { const id = ++next; waiting.set(id, r); child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params: { ...params, _meta } }) + '\n'); });
const times = new Map();
const call = async (label, name, args) => { const at = performance.now(); const m = await rpc('tools/call', { name, arguments: args }); const ms = performance.now() - at; const text = m.result?.content?.find(c => c.type === 'text')?.text; let v = {}; try { v = JSON.parse(text); } catch {}
  const outcome = m.error?.message ?? v.errorCode ?? v.reason ?? v.observation?.state ?? v.state ?? (m.result?.isError ? text?.slice(0, 120) : 'ok'); times.set(label, [...(times.get(label) ?? []), { ms, outcome }]); return v; };
let sessionId;
try {
  let target;
  if (mode === 'existing') { const d = await call('discover', 'browser.existing.discover', {}); const c = d.connectionId && d; if (!c) { console.log("no connection"); throw new Error('stop'); }
    target = { mode: 'existing', connectionId: c.connectionId, target: { kind: 'new_tab', url, instanceId: c.instanceId } }; }
  const s = await call('session_start', 'browser.session.start', target ?? { mode: 'owned', url }); sessionId = s.sessionId; if (!sessionId) { console.log(JSON.stringify(s).slice(0, 600)); throw new Error('stop'); }
  let id = s.nextCommandId ?? 1; const act = (label, action) => call(label, 'browser.act', { sessionId, command: { commandId: id++, action } });
  const t = (role, name) => ({ kind: 'semantic', role, name, exact: true });
  for (let i = 0; i < Number(runs); i++) {
    await call('observe', 'browser.observe', { sessionId }); await call('document', 'browser.document.read', { sessionId }); await call('screenshot', 'browser.screenshot', { sessionId });
    await act('fill', { kind: 'fill', target: t('textbox', 'Search'), value: 'a' + i }); await act('click', { kind: 'click', target: t('button', 'Save') });
    await act('sequence_3', { kind: 'sequence', steps: [{ kind: 'fill', target: t('textbox', 'Search'), value: 'b' + i }, { kind: 'fill', target: t('textbox', 'Name'), value: 'c' }, { kind: 'click', target: t('button', 'Save'), waitFor: { text: 'Saved' } }] });
    await act('navigate', { kind: 'navigate', url: url + '?' + i });
  }
} catch (e) { if (e.message !== 'stop') console.log(e); } finally {
  if (sessionId) await call('session_stop', 'browser.session.stop', { sessionId });
  for (const [k, v] of times) console.log(k.padEnd(14), 'n', v.length, 'median', v.map(x => x.ms).sort((a, b) => a - b)[Math.floor(v.length / 2)].toFixed(0), 'max', Math.max(...v.map(x => x.ms)).toFixed(0), [...new Set(v.map(x => x.outcome))].join(','));
  child.kill(); server.close(); process.exit(0);
}
