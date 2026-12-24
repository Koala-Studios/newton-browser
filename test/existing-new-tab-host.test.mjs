import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {EngineHost} from '../apps/mcp-server/src/browser-runtime/engine-host.ts';
import {createDefaultEngineHost} from '../apps/mcp-server/src/browser-runtime/default-engine-host.ts';
import {temporaryRoot} from '../scripts/prototypes/support.mjs';

test('new existing-browser session attaches before navigating its normalized URL',async()=>{
  const calls=[];let location='about:blank',input;
  const host=new EngineHost(async()=>{throw Error('standalone_forbidden');},async request=>{
    input=request;return {rootTargetId:'tab_7',epoch:'epoch',claimGeneration:1,signal:new AbortController().signal,close:async()=>{},wire:{
      onEvent:()=>()=>{},async send(method,params){calls.push(method);
        if(method==='Target.attachToTarget')return {sessionId:'tab_7'};
        if(method==='Page.navigate'){location=params.url;return {};}
        if(method==='Page.getFrameTree')return {frameTree:{frame:{id:'frame',loaderId:location,url:location}}};
        if(method==='Accessibility.getFullAXTree')return {nodes:[]};return {};
      },
    }};
  });
  try{
    const started=await host.start({mode:'existing',connectionId:'selected',target:{kind:'new_tab',instanceId:'epoch',url:'https://example.test'}});
    assert.deepEqual(input,{connectionId:'selected',instanceId:'epoch'});
    assert.equal(location,'https://example.test/');assert.equal(started.mode,'existing');
    assert.ok(calls.indexOf('Page.enable')<calls.indexOf('Page.navigate'));
    assert.ok(calls.indexOf('Target.attachToTarget')<calls.indexOf('Page.navigate'));
  }finally{await host.close();}
});
test('invalid new-tab URL and conflicting target fields fail before connecting',async()=>{
  let connects=0;
  const host=new EngineHost(async()=>{connects++;},async()=>{connects++;});
  for(const target of [
    {kind:'new_tab',instanceId:'epoch',url:'file:///secret'},
    {kind:'new_tab',instanceId:'epoch',url:'https://example.test/',tabId:1},
    {kind:'tab',instanceId:'epoch',tabId:1,url:'https://example.test/'},
  ])await assert.rejects(host.start({mode:'existing',target}));
  assert.equal(connects,0);await host.close();
});

// Workers listed every open tab only to copy two identifiers that were always the same into a start that needed neither.
test('an address alone opens a new tab in the one connected browser',async()=>{
  const requests=[];
  const host=new EngineHost(async()=>{throw Error('standalone_forbidden');},async request=>{requests.push(request);throw new Error('adapter_unavailable');});
  const start=args=>assert.rejects(host.start({mode:'existing',...args}));
  await start({url:'https://example.test/'});
  await start({target:{kind:'new_tab',url:'https://example.test/'}});
  await start({url:'https://example.test/',connectionId:'selected'});
  assert.deepEqual(requests,[{},{},{connectionId:'selected'}]);
  // A tab's ID means nothing without its browser, and an address cannot go with a target.
  await start({target:{kind:'tab',tabId:3}});
  await start({url:'https://example.test/',target:{kind:'tab',tabId:3,instanceId:'epoch'}});
  await start({url:'file:///secret'});
  assert.equal(requests.length,3);await host.close();
});
test('with several browsers connected, or none, the start says which and opens nothing',async()=>{
  const temp=temporaryRoot('existing-short-start');
  const host=createDefaultEngineHost({...process.env,NEWTON_BROWSER_CONFIG_DIR:temp.root,NEWTON_BROWSER_NATIVE_ADVERTISEMENT:undefined});
  try{
    await assert.rejects(host.start({mode:'existing',url:'https://example.test/'}),{code:'browser_launch_failed',phase:'adapter_unavailable'});
    const directory=path.join(temp.root,'tab-adapter-native','connections');fs.mkdirSync(directory,{recursive:true});
    for(const id of ['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222'])fs.writeFileSync(path.join(directory,`connection-${id}.json`),JSON.stringify({pid:process.pid}));
    await assert.rejects(host.start({mode:'existing',url:'https://example.test/'}),error=>error.code==='invalid_arguments'&&/browser\.existing\.discover/u.test(error.detail));
  }finally{await host.close();temp.remove();}
});

test("closing one page of a session in the person's browser closes that tab and leaves the others", async () => {
  const { existingPageConnection } = await import("../apps/mcp-server/src/existing-page-family.ts");
  let receive; const calls = [], events = [];
  const client = { hello: { capabilities: [] }, signal: new AbortController().signal, close() {}, onEvent(listener) { receive = listener; return () => {}; }, async call(method, args) { calls.push([method, args]); return {}; } };
  const root = { tabId: 7, epoch: "epoch", generation: 1 }, child = { tabId: 8, epoch: "epoch", generation: 2 };
  const { wire } = existingPageConnection(client, root, []);
  wire.onEvent(event => { events.push([event.method, event.params.targetId]); });
  receive({ type: "event", token: root, event: { method: "Newton.pageCreated", params: { token: child }, sessionId: null } });
  await wire.send("Target.closeTarget", { targetId: "tab_8" });
  assert.deepEqual(calls, [["release", { token: child, close: true }]]);
  assert.deepEqual(events.at(-1), ["Target.targetDestroyed", "tab_8"]);
  await assert.rejects(wire.send("Target.closeTarget", { targetId: "tab_8" }), /foreign_target/u);
});
