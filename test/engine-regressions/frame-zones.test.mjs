import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {temporaryRoot} from '../../scripts/prototypes/support.mjs';
import {discoverBrowserExecutable} from '../../apps/mcp-server/src/browser-runtime/browser-discovery.ts';
import {createNewtonIdentity,openProfileStore} from '../../apps/mcp-server/src/browser-runtime/profile-store.ts';
import {EngineHost,ownedEngineConnection} from '../../apps/mcp-server/src/browser-runtime/engine-host.ts';
import {handleEngineMcp} from '../../apps/mcp-server/src/engine-mcp.ts';

// Dec 24: a zone naming a field of an embedded app was refused as unsupported_capability, so the picture was not taken at all.
test('a sensitive zone inside an embedded frame is covered, wherever the frame comes from',{timeout:90_000},async t=>{
  const browser=discoverBrowserExecutable({family:'chrome',env:process.env});
  if(!browser){t.skip('Chrome is unavailable');return;}
  const root=temporaryRoot('frame-zones');let shown='first';
  const server=http.createServer((request,response)=>{
    const port=server.address().port,at=new URL(request.url,'http://x').pathname;
    response.setHeader('content-type','text/html; charset=utf-8');response.setHeader('cache-control','no-store');
    response.end(`<!doctype html><style>html{scrollbar-width:none}body{margin:0}</style>${at==='/app'?`<p id=zone style="margin:30px;font:20px sans-serif">${shown} customer</p>`:`<h1>Shop</h1><iframe style="border:0;width:400px;height:120px" src="http://${at==='/far'?'localhost':'127.0.0.1'}:${port}/app"></iframe>`}`);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const store=openProfileStore(`${root.root}/identities`),identity=createNewtonIdentity(store,{browserFamily:'chrome'});
  const host=new EngineHost(async()=>ownedEngineConnection({executablePath:browser.path,browserFamily:'chrome',profileStore:store,identityId:identity.id,ephemeralIdentity:true}));
  let id=0;
  const call=async(name,args)=>{const {content}=(await handleEngineMcp(host,{jsonrpc:'2.0',id:++id,method:'tools/call',params:{name,arguments:args}},{signal:new AbortController().signal},{rerouteTools:true})).result;return {...JSON.parse(content.at(-1).text),image:content.find(part=>part.type==='image')?.data};};
  try{
    const {sessionId}=await call('browser.session.start',{url:`http://127.0.0.1:${server.address().port}/near`});let commandId=0;
    for(const at of ['/near','/far']){
      const taken=[];
      for(shown of ['first','other']){
        await call('browser.act',{sessionId,command:{commandId:++commandId,action:{kind:'sequence',steps:[{kind:'navigate',url:`http://127.0.0.1:${server.address().port}${at}`},{kind:'wait_for',text:`${shown} customer`}]},observe:'none'}});
        const plain=await call('browser.screenshot',{sessionId}),covered=await call('browser.screenshot',{sessionId,sensitiveZones:[{kind:'selector',selector:'#zone'}]});
        assert.ok(covered.image,JSON.stringify(covered.observation));assert.equal(covered.observation.provenance.maskDisposition,'mask_applied');
        taken.push([plain.image,covered.image]);
      }
      assert.notEqual(taken[0][0],taken[1][0],`${at}: the words show without a zone`);
      assert.equal(taken[0][1],taken[1][1],`${at}: and not with one`);
    }
  }finally{await host.close();server.closeAllConnections();server.close();root.remove();}
});
