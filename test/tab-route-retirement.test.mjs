import test from 'node:test';
import assert from 'node:assert/strict';
import {TabClaims} from '../apps/tab-adapter/src/claims.ts';

test('a frame past the route bound is left out; the claim keeps working and its tab still closes (Dec 3, time.is)',async()=>{
  // time.is holds about 178 cross-site ad frames. Before, frame 129 quarantined the claim: every later command failed,
  // and the session's stop could neither close its tab nor confirm cleanup (cleanup_uncertain, tab left open).
  const sent=[],removed=[];
  const claims=new TabClaims({attach:async()=>{},detach:async()=>{},sendCommand:async(target,method)=>{sent.push({target,method});return {};}},'epoch');
  const owner=claims.bindPort(),token=await claims.createTab(owner,{create:async()=>({id:1}),remove:async()=>{}});
  for(let i=0;i<128;i++)assert.ok(claims.event(1,'Target.attachedToTarget',{sessionId:`frame${i}`}));
  assert.ok(claims.event(1,'Target.attachedToTarget',{sessionId:'frame0'}));
  for(let i=0;i<50;i++)assert.equal(claims.event(1,'Target.attachedToTarget',{sessionId:`ad${i}`,waitingForDebugger:i===0}),undefined);
  // Nobody drives a frame left out, so a paused one runs at once; its own events and its detach stay out too.
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.deepEqual(sent.filter(x=>x.method==='Runtime.runIfWaitingForDebugger').map(x=>x.target),[{tabId:1,sessionId:'ad0'}]);
  assert.equal(claims.event(1,'Page.frameNavigated',{},'ad1'),undefined);
  assert.equal(claims.event(1,'Target.detachedFromTarget',{sessionId:'ad1'},'frame0'),undefined);
  assert.deepEqual(await claims.command(owner,token,'DOM.getDocument',{}),{});
  assert.deepEqual(await claims.command(owner,token,'DOM.getDocument',{},'frame127'),{});
  await assert.rejects(claims.command(owner,token,'DOM.getDocument',{},'ad1'),/foreign_route/);
  await claims.release(owner,token,{remove:async tabId=>{removed.push(tabId);}});
  assert.deepEqual(removed,[1]);
  assert.equal(claims.isClaimed(1),false);
});

test('frame detach settles only commands on that route and forgets its held inputs',async()=>{
  const sent=[];
  const claims=new TabClaims({attach:async()=>{},detach:async()=>{},sendCommand:(target,method,params)=>{
    sent.push({target,method,params});return target.sessionId==='gone'?new Promise(()=>{}):Promise.resolve({ok:true});
  }},'epoch');
  const owner=claims.bindPort(),token=await claims.claim(owner,1);
  for(const sessionId of ['gone','live'])claims.event(1,'Target.attachedToTarget',{sessionId});
  const pending=assert.rejects(claims.command(owner,token,'Input.dispatchKeyEvent',{type:'keyDown',key:'Shift'},'gone'),/route_lost/);
  claims.event(1,'Target.detachedFromTarget',{sessionId:'gone'});
  await pending;
  assert.deepEqual(await claims.command(owner,token,'DOM.getDocument',{},'live'),{ok:true});
  assert.deepEqual(await claims.command(owner,token,'DOM.getDocument',{}),{ok:true});
  await assert.rejects(claims.command(owner,token,'DOM.getDocument',{},'gone'),/foreign_route/);
  await claims.release(owner,token);
  assert.equal(sent.filter(x=>x.params.type==='keyUp').length,0);
});

test('settled acknowledgement cannot cross a detach and reattached route identity',async()=>{
  const claims=new TabClaims({attach:async()=>{},detach:async()=>{},sendCommand:async()=>({})},'epoch');
  const owner=claims.bindPort(),token=await claims.claim(owner,1);
  claims.event(1,'Target.attachedToTarget',{sessionId:'frame'});
  const pending=claims.command(owner,token,'DOM.getDocument',{},'frame');
  // Let the transport fulfill the internal promise before the command continuation.
  await Promise.resolve();
  claims.event(1,'Target.detachedFromTarget',{sessionId:'frame'});
  claims.event(1,'Target.attachedToTarget',{sessionId:'frame'});
  await assert.rejects(pending,/route_lost/);
  assert.deepEqual(await claims.command(owner,token,'DOM.getDocument',{},'frame'),{});
  await claims.release(owner,token);
});
