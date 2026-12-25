import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { temporaryRoot } from '../../scripts/prototypes/support.mjs';
import { discoverBrowserExecutable } from '../../apps/mcp-server/src/browser-runtime/browser-discovery.ts';
import { createNewtonIdentity, openProfileStore } from '../../apps/mcp-server/src/browser-runtime/profile-store.ts';
import { ownedEngineConnection } from '../../apps/mcp-server/src/browser-runtime/engine-host.ts';
import { PageExecutor } from '../../packages/driver/src/page-executor.ts';
import { CommandContext } from '../../packages/driver/src/command-context.ts';

// Dec 22: Chromium's history index already names an entry while its page is still on the way there. Back said it was done
// at once, and a forward sent then was lost: 19 of 240 on a busy machine. The page here is busy each time, so it always was.
const moves = [
  ['/fragment', '/fragment#two', `location.hash='two'`],
  // History keeps the highlight part of a link; the page does not know it.
  ['/text#:~:text=page', '/text#two', `location.hash='two'`, '/text'],
  // An app that moves between addresses without loading a document.
  ['/app', '/app/two', `history.pushState({n:2},'','/app/two')`],
];
test('back, forward and scroll answer for what a busy page did', async () => {
  const temp = temporaryRoot('history-commits');
  const server = http.createServer((req, res) => { res.setHeader('content-type', 'text/html'); setTimeout(() => res.end(req.url === '/one' ? '<h1>one</h1><a href="/slow">Slow</a>' : '<h1>page</h1><script>onkeydown=event=>{window.keyed=event.key}</script>'), req.url === '/slow' ? 600 : 0); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  let executor;
  try {
    const store = openProfileStore(`${temp.root}/identities`);
    const identity = createNewtonIdentity(store, { browserFamily: 'chrome' });
    executor = new PageExecutor(await ownedEngineConnection({ executablePath: discoverBrowserExecutable({ family: 'chrome' }).path, browserFamily: 'chrome', profileStore: store, identityId: identity.id, ephemeralIdentity: true }));
    await executor.start(`${base}/other`);
    const act = async action => {
      const context = new CommandContext(4_000), started = performance.now();
      try { return { ...await executor.act(context, executor.bindPage(), action), ms: performance.now() - started }; }
      catch (error) { return { state: error.code ?? error.message, ms: performance.now() - started }; }
      finally { context.dispose(); }
    };
    const root = () => { const page = executor.bindPage(); return executor.directory.route(executor.directory.binding(page, 1)); };
    const evaluate = async expression => (await executor.connection.wire.send('Runtime.evaluate', { expression, returnByValue: true }, root())).result.value;
    // The page starts working just after the answer, for longer than the move takes otherwise.
    const busy = () => evaluate('setTimeout(()=>{const end=performance.now()+400;while(performance.now()<end);},0)');
    for (const [path, second, move, shown = path] of moves) {
      assert.equal((await act({ kind: 'navigate', url: base + path })).state, 'met');
      await evaluate(`${move};0`);
      const seen = [];
      for (const kind of ['back', 'forward', 'back', 'forward']) { await busy(); const { state } = await act({ kind }); seen.push([kind, state, executor.directory.inventory()[0].url.replace(base, '').replace(/#$/u, '')]); }
      assert.deepEqual(seen, [['back', 'met', shown], ['forward', 'met', second], ['back', 'met', shown], ['forward', 'met', second]]);
    }
    // A page busy for longer than the short look still says it scrolled, and one that cannot scroll says it did not move.
    await evaluate(`document.body.style.height='4000px';0`); await busy();
    assert.equal((await act({ kind: 'scroll', x: 0, y: 300 })).state, 'met');
    await evaluate(`document.body.style.height='';scrollTo(0,0);0`);
    assert.equal((await act({ kind: 'scroll', x: 0, y: 300 })).state, 'unknown');
    // To another document and back.
    assert.equal((await act({ kind: 'navigate', url: `${base}/other` })).state, 'met');
    await busy(); assert.equal((await act({ kind: 'back' })).state, 'met');
    await busy(); assert.equal((await act({ kind: 'forward' })).state, 'met');
    assert.equal(await evaluate('location.pathname'), '/other');
    // Dec 24: back right after a click on a link left the page before the link's page had come: it went one page too far
    // or nowhere, and the link's page opened after all.
    const link = { kind: 'click', target: { kind: 'semantic', role: 'link', name: 'Slow' } };
    for (const [step, address] of [[{ kind: 'back' }, '/one'], [{ kind: 'reload' }, '/slow'], [{ kind: 'press', keys: ['x'] }, '/slow']]) {
      assert.equal((await act({ kind: 'navigate', url: `${base}/one` })).state, 'met');
      await act(link); assert.ok(['met', 'not_requested'].includes((await act(step)).state), step.kind);
      if (step.kind === 'press') assert.equal(await evaluate('window.keyed'), 'x', 'the key went to the new page');
      await new Promise(resolve => setTimeout(resolve, 900));
      assert.equal(await evaluate('location.pathname'), address, step.kind);
    }
  } finally { if (executor) await executor.close(); await new Promise(resolve => server.close(resolve)); temp.remove(); }
});
