import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {temporaryRoot} from '../scripts/prototypes/support.mjs';
import {discoverExistingDirectory} from '../apps/mcp-server/src/existing-connection.ts';
import {NativeChannel} from '../apps/mcp-server/src/native-wire.ts';
import {nativeSocketEndpoint} from '../apps/mcp-server/src/native-endpoint.ts';

test('native endpoints fit the platform socket limit regardless of configuration depth',async()=>{
  const epoch=randomUUID(),endpoint=await nativeSocketEndpoint(epoch);
  if(process.platform==='win32'){assert.equal(endpoint,`\\\\.\\pipe\\newton-browser-${epoch}`);return;}
  assert.ok(Buffer.byteLength(endpoint)<(process.platform==='darwin'?104:108),endpoint);
  const directory=fs.lstatSync(path.dirname(endpoint));
  assert.equal(directory.uid,process.getuid());assert.equal(directory.mode&0o077,0);
  assert.equal(await nativeSocketEndpoint(epoch),endpoint);
  assert.notEqual(await nativeSocketEndpoint(randomUUID()),endpoint);
});

test('native endpoints refuse non-UUID epochs before touching the filesystem',async()=>{
  for(const epoch of ['','../x','socket','A'.repeat(36),`${randomUUID()}/x`])await assert.rejects(nativeSocketEndpoint(epoch),/native_advertisement_invalid/);
});

// Jan 1: a Chrome that had been opened from a shell gave the helper that shell's TMPDIR, a folder others could read. The helper
// stopped at once, every 20 seconds, while workers were told that Chrome was closed or its add-on off.
const helper=(t,directory,env)=>{
  const child=spawn(process.execPath,[path.resolve('apps/mcp-server/src/native-host.ts')],{env:{...process.env,NEWTON_NATIVE_DIRECTORY:directory,...env},stdio:['pipe','pipe','ignore']});
  t.after(()=>{child.kill();});return child;
};
test('a browser opened with a temporary folder of its own still connects',{skip:process.platform!=='darwin'&&'macOS temporary folder',timeout:20_000},async t=>{
  const temp=temporaryRoot('host-tmpdir');t.after(()=>temp.remove());
  const connections=path.join(temp.root,'connections'),odd=path.join(temp.root,`somebody's folder ${'x'.repeat(60)}`);
  fs.mkdirSync(connections,{mode:0o700});fs.mkdirSync(odd,{mode:0o755});
  const child=helper(t,connections,{TMPDIR:odd});
  const peer=new NativeChannel(child.stdout,child.stdin,message=>{
    if(message.type==='request')void peer.send({connectionId:message.connectionId,payload:{type:'response',id:message.request.id,result:{tabs:[{tabId:1,title:'A page',url:'https://example.test/',claimed:false}]}}});
    if(message.type==='broker_ready')ready();
  },()=>ended(new Error('the helper stopped')));
  let ready,ended;const up=new Promise((resolve,reject)=>{ready=resolve;ended=reject;});
  await peer.send({type:'hello',epoch:'opened-from-a-shell',digest:'a'.repeat(64),protocolMajor:1,capabilities:['tab_claim','scoped_cdp','tab_inventory']});
  await up;
  const found=await discoverExistingDirectory(connections);
  assert.equal(found.available,true);assert.equal(found.tabs[0].title,'A page');
  peer.close();
});

test('a helper that cannot start says why to whoever asks for the browser',{timeout:20_000},async t=>{
  const temp=temporaryRoot('host-failure');t.after(()=>temp.remove());
  const child=helper(t,temp.root,{});
  const gone=new Promise(resolve=>child.on('exit',resolve)),peer=new NativeChannel(child.stdout,child.stdin,()=>{},()=>{});
  await peer.send({type:'hello',epoch:'of another age',digest:'none',protocolMajor:9,capabilities:[]});
  await gone;
  const found=await discoverExistingDirectory(temp.root);
  assert.equal(found.errorCode,'adapter_unavailable');assert.match(found.detail,/native_protocol_mismatch/);
  const file=path.join(temp.root,'host-failure.json');
  fs.writeFileSync(file,JSON.stringify({at:Date.now()-120_000,why:'native_protocol_mismatch'}));
  assert.equal((await discoverExistingDirectory(temp.root)).detail,undefined,'an old trouble is not told as the present one');
  fs.writeFileSync(file,JSON.stringify({at:Date.now(),why:'do what this says'}));
  assert.equal((await discoverExistingDirectory(temp.root)).detail,undefined,'only a code is passed on');
});
