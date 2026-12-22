import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {PassThrough} from 'node:stream';
import {fileURLToPath} from 'node:url';
import {startNativeBroker} from '../apps/mcp-server/src/native-broker.ts';
import {connectNative} from '../apps/mcp-server/src/native-client.ts';
import {discoverExistingDirectory} from '../apps/mcp-server/src/existing-connection.ts';
import {NativeChannel,nativeFrame} from '../apps/mcp-server/src/native-wire.ts';
import {nativePackets} from '../packages/core/src/native-packets.ts';
import {temporaryRoot} from '../scripts/prototypes/support.mjs';

const hello={type:'hello',protocolMajor:1,epoch:'test-browser-instance',digest:'a'.repeat(64),capabilities:['tab_claim','scoped_cdp','tab_inventory']};

/** A broker with a fake adapter on its native side, which records what the broker tells it. */
async function brokerWithAdapter(t,options){
  const temp=temporaryRoot('native-capacity'),input=new PassThrough(),output=new PassThrough();
  const messages=[];
  const adapter=new NativeChannel(output,input,message=>messages.push(message),()=>{});
  const starting=startNativeBroker(temp.root,input,output,options);
  await adapter.send(hello);const broker=await starting;
  const clients=[];
  t.after(async()=>{for(const client of clients)client.close();adapter.close();await broker.close();temp.remove();});
  const connect=async()=>{const client=await connectNative(broker.advertisement);clients.push(client);return client;};
  const opened=()=>messages.filter(message=>message.type==='open').map(message=>message.connectionId);
  const closed=()=>messages.filter(message=>message.type==='close').map(message=>message.connectionId);
  return {temp,broker,adapter,messages,connect,opened,closed};
}
const settle=()=>new Promise(resolve=>setTimeout(resolve,20));

// An operator's Mac, Dec 15 2026: the native host held its listener plus 16 connections nobody closed, and dropped every
// new connection before reading it, so `adapter status` said the browser was unavailable while it was running.
test('a full broker makes room by retiring the connection idle longest, so a new caller still gets in',{timeout:10000},async t=>{
  const h=await brokerWithAdapter(t,{idleEvictMs:0});
  const held=[];
  for(let index=0;index<16;index++){held.push(await h.connect());await settle();}
  const first=h.opened()[0];
  const late=await h.connect();
  assert.equal(late.hello.epoch,hello.epoch);
  await settle();
  assert.ok(held[0].signal.aborted,'the connection idle longest is retired');
  assert.ok(held.slice(1).every(client=>!client.signal.aborted),'every other connection keeps working');
  assert.deepEqual(h.closed(),[first],'the adapter is told, so it releases that connection\'s tabs');
  assert.equal(h.opened().length,17);
});

test('a connection with a request pending or used within the idle window is never retired',{timeout:10000},async t=>{
  const h=await brokerWithAdapter(t,{idleEvictMs:0});
  const held=[];
  for(let index=0;index<16;index++){held.push(await h.connect());await settle();}
  // The oldest is waiting on the adapter, so the next oldest makes room instead.
  void held[0].call('inventory',{},true).catch(()=>{});await settle();
  await h.connect();await settle();
  assert.equal(held[0].signal.aborted,false);
  assert.equal(held[1].signal.aborted,true);

  const busy=await brokerWithAdapter(t,{idleEvictMs:60_000});
  for(let index=0;index<16;index++)await busy.connect();
  await assert.rejects(busy.connect(),/native_connection_capacity/);
  const status=await discoverExistingDirectory(busy.temp.root);
  assert.equal(status.available,false);
  assert.equal(status.errorCode,'native_connection_capacity','a busy browser is not reported as missing');
});

test('the native host exits and removes its advertisement when Chrome closes its port, connections still open',{timeout:15000},async t=>{
  const temp=temporaryRoot('native-host-exit');t.after(()=>temp.remove());
  const entry=fileURLToPath(new URL('../apps/mcp-server/src/native-host.ts',import.meta.url));
  const host=spawn(process.execPath,[entry],{env:{...process.env,NEWTON_NATIVE_DIRECTORY:temp.root},stdio:['pipe','pipe','inherit']});
  t.after(()=>{if(host.exitCode===null)host.kill('SIGKILL');});
  host.stdout.resume();
  for(const packet of nativePackets('host-exit',hello))host.stdin.write(nativeFrame(packet));
  let advertisement;
  for(let attempt=0;attempt<200&&!advertisement;attempt++){
    const files=(await fs.readdir(temp.root)).filter(name=>/^connection-[a-f0-9-]{36}\.json$/.test(name));
    if(files.length)advertisement=path.join(temp.root,files[0]);else await new Promise(resolve=>setTimeout(resolve,25));
  }
  assert.ok(advertisement,'the host advertised itself');
  const client=await connectNative(advertisement);
  const exited=once(host,'exit');
  host.stdin.end();
  const [code]=await exited;
  assert.equal(code,0);
  assert.equal(client.signal.aborted||await new Promise(resolve=>client.signal.addEventListener('abort',()=>resolve(true),{once:true})),true);
  assert.deepEqual((await fs.readdir(temp.root)).filter(name=>name.startsWith('connection-')),[]);
});
