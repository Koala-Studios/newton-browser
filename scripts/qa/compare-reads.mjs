// Development-only: the same page read through role queries and through the DOM-first pass; prints what differs and the time.
import { temporaryRoot } from '../prototypes/support.mjs';
import { discoverBrowserExecutable } from '../../apps/mcp-server/src/browser-runtime/browser-discovery.ts';
import { createNewtonIdentity, openProfileStore } from '../../apps/mcp-server/src/browser-runtime/profile-store.ts';
import { ownedEngineConnection } from '../../apps/mcp-server/src/browser-runtime/engine-host.ts';
import { PageExecutor } from '../../packages/driver/src/page-executor.ts';
import { readAXSnapshot } from '../../packages/driver/src/ax-snapshot.ts';
import { readAXControls } from '../../packages/driver/src/control-reader.ts';
const URLS = process.argv.slice(2);
const temp = temporaryRoot('reads'); let executor;
try {
  const store = openProfileStore(`${temp.root}/identities`), identity = createNewtonIdentity(store, { browserFamily: 'chrome' });
  const c = await ownedEngineConnection({ executablePath: discoverBrowserExecutable({ family: 'chrome' }).path, browserFamily: 'chrome', profileStore: store, identityId: identity.id, ephemeralIdentity: true });
  executor = new PageExecutor(c); await executor.start('about:blank');
  for (const url of URLS) try {
    const first = executor.bindPage(); await c.wire.send('Page.navigate', { url }, executor.directory.route(executor.directory.binding(first, 1)));
    await new Promise(r => setTimeout(r, 4500));
    const page = executor.bindPage(), binding = executor.directory.binding(page, 1), route = executor.directory.route(binding);
    const read = async world => { let queries = 0; const at = performance.now(); const r = await readAXSnapshot((m, p) => { if (m === 'Accessibility.queryAXTree') queries++; return c.wire.send(m, p, route); }, page.frameId, undefined, undefined, undefined, false, world);
      const ms = performance.now() - at, v = readAXControls(r.nodes, undefined, true); return { ms, queries, incomplete: r.incomplete, primary: r.primary.size, ids: new Map(v.controls.map(x => [x.backendNodeId, `${x.view.role}:${x.view.name.slice(0, 30)}`])) }; };
    const old = await read(), now = await read(() => executor.readonlyWorlds.context(binding)), again = await read();
    const only = (a, b) => [...a.ids].filter(([id]) => !b.ids.has(id)).map(([, n]) => n);
    console.log(new URL(url).host.padEnd(26), `${old.ms.toFixed(0)}→${now.ms.toFixed(0)}ms`, now.queries ? 'FELL BACK' : 'dom', `controls ${old.ids.size}/${now.ids.size}`, `incomplete ${old.incomplete}/${now.incomplete}`, 'missing', JSON.stringify(only(old, now).filter(n => only(again, now).includes(n)).slice(0, 6)), 'extra', JSON.stringify(only(now, again).slice(0, 5)), only(now, again).length);
  } catch (error) { console.log(url, 'ERR', error.message); }
} finally { await executor?.close(); temp.remove(); } process.exit(0);
