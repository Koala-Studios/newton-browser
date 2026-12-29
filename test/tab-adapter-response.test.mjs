import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { NativeAssembly, nativePackets } from '../packages/core/src/native-packets.ts';

test('actual adapter worker returns an oversized-response error and retains the same tab claim', {timeout:5000},async()=>{
  const bundled=await build({entryPoints:[fileURLToPath(new URL('../apps/tab-adapter/src/worker.ts',import.meta.url))],bundle:true,write:false,platform:'browser',format:'iife',logLevel:'silent'});
  let receive;let next=0;let detached=0;
  const pending=new Map(),assembly=new NativeAssembly();
  const listener={addListener(){}};
  const chrome={
    runtime:{id:'a'.repeat(32),getURL:file=>'chrome-extension://'+'a'.repeat(32)+'/'+file,reload(){},onMessage:listener,onStartup:listener,onInstalled:listener,
      connectNative:name=>{assert.equal(name,'newton.browser.'+'a'.repeat(32));return {onMessage:{addListener(fn){receive=fn;}},onDisconnect:listener,postMessage(packet){
        const result=assembly.accept(packet)?.value;if(result?.payload?.type!=='response')return;
        const resolve=pending.get(result.payload.id);pending.delete(result.payload.id);resolve?.(result.payload);
      }};}},
    debugger:{attach:async()=>{},detach:async()=>{detached++;},onEvent:listener,onDetach:listener,
      sendCommand:async(_target,method)=>method==='Accessibility.getFullAXTree'?{nodes:[{name:{value:'x'.repeat(5*1024*1024)}}]}:{root:{nodeId:1}}},
    tabs:{query:async()=>[],onCreated:listener,onRemoved:listener,onActivated:listener,onUpdated:listener},
    webNavigation:{onCreatedNavigationTarget:listener},
  };
  vm.runInNewContext(bundled.outputFiles[0].text,{chrome,crypto:webcrypto,fetch:async()=>({arrayBuffer:async()=>new ArrayBuffer(0)}),URL,TextEncoder,TextDecoder,performance,setTimeout,clearTimeout});
  const deliver=value=>{for(const packet of nativePackets('message'+(++next),value))receive(packet);};
  const request=(method,args)=>{const id=++next;const result=new Promise(resolve=>pending.set(id,resolve));deliver({type:'request',connectionId:'worker',request:{id,method,args}});return result;};
  deliver({type:'open',connectionId:'worker'});
  const claim=await request('claim',{tabId:1});assert.ok(claim.result?.generation);
  const oversized=await request('command',{token:claim.result,method:'Accessibility.getFullAXTree',params:{}});
  assert.equal(oversized.error,'native_message_limit');
  const following=await request('command',{token:claim.result,method:'DOM.getDocument',params:{depth:0}});
  assert.equal(following.result.root.nodeId,1);assert.equal(detached,0);
  await request('release',{token:claim.result});assert.equal(detached,1);assert.equal(pending.size,0);
});

// Chrome runs the worker only for events it listens to, so it must listen at browser launch and on ordinary browsing.
test('adapter worker starts with the browser and on tab activity so its native connection comes back on its own',{timeout:5000},async()=>{
  const bundled=await build({entryPoints:[fileURLToPath(new URL('../apps/tab-adapter/src/worker.ts',import.meta.url))],bundle:true,write:false,platform:'browser',format:'iife',logLevel:'silent'});
  const registered=new Set();let connections=0;
  const listen=name=>({addListener(){registered.add(name);}});const listener={addListener(){}};
  const chrome={
    runtime:{id:'a'.repeat(32),getURL:file=>'chrome-extension://'+'a'.repeat(32)+'/'+file,reload(){},onMessage:listener,onStartup:listen('startup'),onInstalled:listen('installed'),
      connectNative:()=>{connections++;return {onMessage:listener,onDisconnect:listener,postMessage(){}};}},
    debugger:{attach:async()=>{},detach:async()=>{},onEvent:listener,onDetach:listener,sendCommand:async()=>({})},
    tabs:{query:async()=>[],onCreated:listener,onRemoved:listener,onActivated:listen('activated'),onUpdated:listen('updated')},
    webNavigation:{onCreatedNavigationTarget:listener},
  };
  vm.runInNewContext(bundled.outputFiles[0].text,{chrome,crypto:webcrypto,fetch:async()=>({arrayBuffer:async()=>new ArrayBuffer(0)}),URL,TextEncoder,TextDecoder,performance,setTimeout,clearTimeout});
  assert.deepEqual([...registered].sort(),['activated','installed','startup','updated']);
  assert.equal(connections,1);
});

// An operator's Mac, Dec 15 2026: after its native host was killed, the add-on stayed unreachable until its setup page was
// opened, because the worker connected once at start and never again.
test('adapter worker starts a new native host when its host exits, releasing the old connections\' tabs',{timeout:8000},async()=>{
  const bundled=await build({entryPoints:[fileURLToPath(new URL('../apps/tab-adapter/src/worker.ts',import.meta.url))],bundle:true,write:false,platform:'browser',format:'iife',logLevel:'silent'});
  const listener={addListener(){}};const ports=[];let attached=0,detached=0;
  const connectNative=()=>{
    const port={received:[],assembly:new NativeAssembly(),messages:[],disconnect:[],waiters:[],
      onMessage:{addListener(fn){port.messages.push(fn);}},onDisconnect:{addListener(fn){port.disconnect.push(fn);}},
      postMessage(packet){const value=port.assembly.accept(packet)?.value;if(!value)return;port.received.push(value);for(const waiter of port.waiters.splice(0))waiter();}};
    ports.push(port);return port;
  };
  const chrome={
    runtime:{id:'a'.repeat(32),getURL:file=>'chrome-extension://'+'a'.repeat(32)+'/'+file,reload(){},onMessage:listener,onStartup:listener,onInstalled:listener,connectNative},
    debugger:{attach:async()=>{attached++;},detach:async()=>{detached++;},onEvent:listener,onDetach:listener,sendCommand:async()=>({})},
    tabs:{query:async()=>[],onCreated:listener,onRemoved:listener,onActivated:listener,onUpdated:listener},
    webNavigation:{onCreatedNavigationTarget:listener},
  };
  vm.runInNewContext(bundled.outputFiles[0].text,{chrome,crypto:webcrypto,fetch:async()=>({arrayBuffer:async()=>new ArrayBuffer(0)}),URL,TextEncoder,TextDecoder,performance,setTimeout,clearTimeout});
  let next=0;
  const until=async(port,match)=>{while(!port.received.some(match))await new Promise(resolve=>port.waiters.push(resolve));return port.received.find(match);};
  const deliver=(port,value)=>{for(const packet of nativePackets('message'+(++next),value))for(const fn of port.messages)fn(packet);};
  const claim=async(port,tabId)=>{const id=++next;deliver(port,{type:'request',connectionId:'owner',request:{id,method:'claim',args:{tabId}}});
    return (await until(port,value=>value.payload?.id===id)).payload;};

  const first=await until(ports[0],value=>value.type==='hello');
  deliver(ports[0],{type:'broker_ready'});deliver(ports[0],{type:'open',connectionId:'owner'});
  assert.ok((await claim(ports[0],7)).result?.generation);assert.equal(attached,1);

  for(const fn of ports[0].disconnect)fn();
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(detached,1,'the lost connection\'s tab is released');
  assert.equal(ports.length,1,'not reconnected in the same tick');
  for(let waited=0;!ports[1]&&waited<3000;waited+=50)await new Promise(resolve=>setTimeout(resolve,50));
  assert.ok(ports[1],'a new host is started');
  const second=await until(ports[1],value=>value.type==='hello');
  assert.equal(second.epoch,first.epoch);assert.equal(second.digest,first.digest);

  deliver(ports[1],{type:'broker_ready'});deliver(ports[1],{type:'open',connectionId:'owner'});
  const again=await claim(ports[1],7);
  assert.ok(again.result?.generation>0,'the new host\'s callers can claim tabs');assert.equal(attached,2);
  // The old port is gone: anything still arriving there is ignored.
  deliver(ports[0],{type:'open',connectionId:'stale'});
  for(const fn of ports[0].disconnect)fn();
  await new Promise(resolve=>setTimeout(resolve,1200));
  assert.equal(ports.length,2,'a stale port\'s disconnect starts no extra host');
});

// An operator's Mac, Dec 28 2026: after an afternoon of sleep the browser was open and the add-on was not reachable. It had
// given up after six tries, the last of them later than the 30 seconds after which Chrome ends a worker that does nothing.
test('adapter worker never gives up on its native host, nor waits as long as Chrome lets a worker idle',{timeout:5000},async()=>{
  const bundled=await build({entryPoints:[fileURLToPath(new URL('../apps/tab-adapter/src/worker.ts',import.meta.url))],bundle:true,write:false,platform:'browser',format:'iife',logLevel:'silent'});
  const listener={addListener(){}},timers=[];let gone;
  const chrome={
    runtime:{id:'a'.repeat(32),getURL:file=>'chrome-extension://'+'a'.repeat(32)+'/'+file,reload(){},onMessage:listener,onStartup:listener,onInstalled:listener,
      connectNative:()=>({onMessage:listener,onDisconnect:{addListener(fn){gone=fn;}},postMessage(){}})},
    debugger:{attach:async()=>{},detach:async()=>{},onEvent:listener,onDetach:listener,sendCommand:async()=>({})},
    tabs:{query:async()=>[],onCreated:listener,onRemoved:listener,onActivated:listener,onUpdated:listener},
    webNavigation:{onCreatedNavigationTarget:listener},
  };
  vm.runInNewContext(bundled.outputFiles[0].text,{chrome,crypto:webcrypto,fetch:async()=>({arrayBuffer:async()=>new ArrayBuffer(0)}),URL,TextEncoder,TextDecoder,performance,clearTimeout(){},setTimeout:(fn,ms)=>{timers.push([fn,ms]);return timers.length;}});
  for(let lost=0;lost<40;lost++){
    timers.length=0;gone();
    const [again,ms]=timers.at(-1)??[];
    assert.ok(again,`it tries again after ${lost} hosts lost`);assert.ok(ms<=20_000,`${ms} ms`);
    again();
  }
});
