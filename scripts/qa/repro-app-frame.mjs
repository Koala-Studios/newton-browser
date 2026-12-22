// Development-only: name clicks, text waits and a download inside a cross-site app frame while small frames beside it come and go.
import http from 'node:http';
import { temporaryRoot } from '../prototypes/support.mjs';
import { discoverBrowserExecutable } from '../../apps/mcp-server/src/browser-runtime/browser-discovery.ts';
import { createNewtonIdentity, openProfileStore } from '../../apps/mcp-server/src/browser-runtime/profile-store.ts';
import { ownedEngineConnection } from '../../apps/mcp-server/src/browser-runtime/engine-host.ts';
import { PageExecutor } from '../../packages/driver/src/page-executor.ts';
import { SessionEngine } from '../../packages/driver/src/session-engine.ts';
const churn = (host, port, ms) => `<script>setInterval(()=>{document.getElementById('churn')?.remove();const f=document.createElement('iframe');f.id='churn';f.src='http://${host}:${port}/tiny?'+Math.random();f.style='width:40px;height:20px';document.body.append(f);},${ms})</script>`;
const temp = temporaryRoot('app-frame-repro'); let executor, server;
try {
  server = http.createServer((q, r) => {
    const url = new URL(q.url, 'http://x'), port = server.address().port; r.setHeader('content-type', 'text/html; charset=utf-8');
    if (url.pathname === '/tiny') return r.end('<button>tiny</button>');
    if (url.pathname === '/file.csv') { r.setHeader('content-type', 'text/csv'); r.setHeader('content-disposition', 'attachment; filename="prices.csv"'); return r.end('a,b\n1,2\n'); }
    if (url.pathname === '/slow') return void setTimeout(() => r.end('<title>Slow</title><h1>Second page</h1>'), 900);
    if (url.pathname === '/app') return r.end(`<title>App</title><h1>Custom Prices</h1><button onclick="this.textContent='Customized';setTimeout(()=>this.textContent='Customize',60)">Customize</button><a href="/file.csv">Download prices</a>${url.searchParams.has('c') ? churn('[::1]', port, 90) : ''}`);
    r.end(`<title>Admin</title><h1>First page</h1><button>Save</button>${url.searchParams.has('c') ? churn('localhost', port, 70) : ''}<iframe name="app" style="width:800px;height:400px" src="http://localhost:${port}/app?${url.searchParams.has('c') ? 'c' : ''}"></iframe>`);
  });
  await new Promise(d => server.listen(0, '::', d)); const origin = `http://127.0.0.1:${server.address().port}`;
  const store = openProfileStore(`${temp.root}/identities`), identity = createNewtonIdentity(store, { browserFamily: 'chrome' });
  executor = new PageExecutor(await ownedEngineConnection({ executablePath: discoverBrowserExecutable({ family: 'chrome' }).path, browserFamily: 'chrome', profileStore: store, identityId: identity.id, ephemeralIdentity: true, downloadDirectory: `${temp.root}/downloads` }));
  await executor.start(`${origin}/`); const engine = new SessionEngine('repro', executor);
  const act = async (action, timeoutMs = 6000) => { const at = performance.now(); const r = await engine.submit({ commandId: engine.nextCommandId, action, timeoutMs, maxBytes: 8192, observe: 'none' }); return { r, ms: performance.now() - at }; };
  const tally = async (label, n, action) => { const seen = {}; let ms = 0; for (let i = 0; i < n; i++) { const { r, ms: took } = await act(action); ms += took; const key = r.errorCode ?? r.postcondition.state; seen[key] = (seen[key] ?? 0) + 1; } console.log(label, JSON.stringify(seen), `${(ms / n).toFixed(0)}ms avg`); };
  const click = name => ({ kind: 'click', target: { kind: 'semantic', role: 'button', name } });
  for (const c of ['', 'c']) {
    await act({ kind: 'navigate', url: `${origin}/?${c}` }); await new Promise(d => setTimeout(d, 700));
    await tally(`${c ? 'churning' : 'still'} name click in app frame`, 25, click('Customize'));
    await tally(`${c ? 'churning' : 'still'} name click in top page`, 15, click('Save'));
    await tally(`${c ? 'churning' : 'still'} text wait in app frame`, 15, { kind: 'wait_for', text: 'Custom Prices', timeoutMs: 3000 });
  }
  await act({ kind: 'navigate', url: `${origin}/` });
  const nav = await act({ kind: 'sequence', steps: [{ kind: 'navigate', url: `${origin}/slow` }, { kind: 'wait_for', text: 'First page', timeoutMs: 1500 }] });
  console.log('previous page text after navigate:', nav.r.errorCode ?? nav.r.postcondition.state);
  await act({ kind: 'navigate', url: `${origin}/` }); await new Promise(d => setTimeout(d, 500));
  const dl = await act({ kind: 'click', target: { kind: 'semantic', role: 'link', name: 'Download prices' } }); await new Promise(d => setTimeout(d, 1200));
  console.log('download click:', dl.r.reason, dl.r.errorCode, dl.r.detail, JSON.stringify(executor.downloads?.list?.(5) ?? 'no list'));
} finally { await executor?.close().catch(() => {}); server?.close(); temp.remove(); } process.exit(0);
