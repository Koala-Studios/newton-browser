import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {temporaryRoot} from '../../scripts/prototypes/support.mjs';
import {discoverBrowserExecutable} from '../../apps/mcp-server/src/browser-runtime/browser-discovery.ts';
import {createNewtonIdentity,openProfileStore} from '../../apps/mcp-server/src/browser-runtime/profile-store.ts';
import {EngineHost,ownedEngineConnection} from '../../apps/mcp-server/src/browser-runtime/engine-host.ts';
import {handleEngineMcp} from '../../apps/mcp-server/src/engine-mcp.ts';

// Dec 24, two days of real calls: 274 of 754 points hit something without a name (mostly number and text fields in an
// embedded app), and 149 receipts said that a frame started loading, not what. The next call was a screenshot to find out.
const APP=`<!doctype html><style>html{scrollbar-width:none}body{margin:0}body>*{position:absolute;left:10px;margin:0;height:24px}</style>
<div style="top:10px"><span>Quantity</span> <input id=n type=number value=731 style="width:90px"></div>
<div style="top:50px"><div>Price for one</div></div><div style="top:80px"><input id=t value=secretvalue></div>
<div style="top:120px"><button style="width:40px;height:24px"><svg width=10 height=10></svg></button><b>Delete row</b></div>
<ul style="top:220px"><li style="height:24px">Second <b>order</b></li></ul>
<a href="/next?key=private" style="top:280px">Next step</a>`;
test('a click on something without a name tells the words beside it, and a frame that starts loading tells where',{timeout:90_000},async t=>{
  const browser=discoverBrowserExecutable({family:'chrome',env:process.env});
  if(!browser){t.skip('Chrome is unavailable');return;}
  const root=temporaryRoot('told-clicks');
  const server=http.createServer((request,response)=>{
    response.setHeader('content-type','text/html; charset=utf-8');
    response.end(request.url==='/'?`<!doctype html><style>html{scrollbar-width:none}body{margin:0}</style><iframe style="border:0;width:600px;height:400px" src="http://localhost:${server.address().port}/app"></iframe>`:request.url==='/app'?APP:'<p>Next</p>');
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const store=openProfileStore(`${root.root}/identities`),identity=createNewtonIdentity(store,{browserFamily:'chrome'});
  const host=new EngineHost(async()=>ownedEngineConnection({executablePath:browser.path,browserFamily:'chrome',profileStore:store,identityId:identity.id,ephemeralIdentity:true}));
  let id=0;
  const call=async(name,args)=>JSON.parse((await handleEngineMcp(host,{jsonrpc:'2.0',id:++id,method:'tools/call',params:{name,arguments:args}},{signal:new AbortController().signal},{rerouteTools:true,compact:true})).result.content.at(-1).text);
  try{
    const {sessionId}=await call('browser.session.start',{url:`http://127.0.0.1:${server.address().port}/`});
    let commandId=0;
    const act=action=>call('browser.act',{sessionId,command:{commandId:++commandId,action,observe:'none'}});
    await act({kind:'wait_for',text:'Next step'});
    const {captureId}=(await call('browser.screenshot',{sessionId})).observation.provenance;
    const at=async(x,y)=>(await act({kind:'click_at',captureId,x,y})).steps[0];
    const hits={};for(const [name,x,y] of [['number',100,20],['text',60,90],['icon',30,130],['item',60,230]])hits[name]=(await at(x,y)).hit;
    assert.equal(hits.number.near,'Quantity');assert.equal(hits.text.near,'Price for one');assert.equal(hits.icon.near,'Delete row');assert.match(`${hits.item.name} ${hits.item.near}`,/Second order/);
    assert.doesNotMatch(JSON.stringify(hits),/731|secretvalue/,'a field\'s value is not told');
    const {hit,navigation}=await at(40,290);
    assert.equal(hit.name,'Next step');assert.equal(hit.near,undefined);
    assert.deepEqual(navigation,{state:'started',url:`http://localhost:${server.address().port}/next`,inFrame:true});
  }finally{await host.close();server.closeAllConnections();server.close();root.remove();}
});
