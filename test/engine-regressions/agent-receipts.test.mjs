import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {temporaryRoot} from '../../scripts/prototypes/support.mjs';
import {discoverBrowserExecutable} from '../../apps/mcp-server/src/browser-runtime/browser-discovery.ts';
import {createNewtonIdentity,openProfileStore} from '../../apps/mcp-server/src/browser-runtime/profile-store.ts';
import {EngineHost,ownedEngineConnection} from '../../apps/mcp-server/src/browser-runtime/engine-host.ts';
import {handleEngineMcp} from '../../apps/mcp-server/src/engine-mcp.ts';

// Dec 8 2026, Forms QA (Docket #726-#728): page coordinates sent against a clipped capture clicked something else and
// the receipt only said the dispatch was acknowledged; a screenshot right after a click caught an app frame mid-load
// and nothing said so. Receipts now name what a point hit and the navigation a click started, and a screenshot says
// the page is still loading.
const HOME=`<!doctype html><title>Receipts</title><body style="margin:0">
  <button id="save" style="position:absolute;left:100px;top:100px;width:120px;height:40px" onclick="this.textContent='Saved '+(++this.dataset.n)" data-n="0">Save</button>
  <table style="position:absolute;left:100px;top:200px;border-collapse:collapse"><tr id="row" onclick="document.title='row opened'"><td style="width:40px;height:30px"><input type="checkbox" aria-label="Select order 1001" style="width:20px;height:20px;margin:0"></td><td style="width:200px">Order 1001</td></tr></table>
  <a id="next" href="/next" style="position:absolute;left:100px;top:300px;display:block;width:120px;height:30px">Next page</a>
  <a id="slow" href="/slow-frame" style="position:absolute;left:300px;top:300px;display:block;width:120px;height:30px">Embedded app</a></body>`;

test('click_at names what it hit, a scaled capture maps back, clicks report navigations, screenshots report loading',{timeout:90_000},async t=>{
  const browser=discoverBrowserExecutable({family:'chrome',env:process.env});
  if(!browser){t.skip('Chrome is unavailable');return;}
  const root=temporaryRoot('agent-receipts');
  let release;
  const server=http.createServer((request,response)=>{
    response.setHeader('content-type','text/html; charset=utf-8');
    if(request.url==='/next'){response.end('<!doctype html><title>Next</title><p>Next</p>');return;}
    if(request.url==='/slow-frame'){response.end('<!doctype html><title>Admin</title><p>Admin shell</p><iframe title="App" style="width:400px;height:200px" src="/app"></iframe>');return;}
    // The embedded app commits at once and finishes its document only when the test lets it.
    if(request.url==='/app'){response.write('<!doctype html><title>App</title><nav>Offers</nav>'+' '.repeat(4096));release=()=>response.end('<nav>Forms</nav>');return;}
    response.end(HOME);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base=`http://127.0.0.1:${server.address().port}`;
  const store=openProfileStore(`${root.root}/identities`),identity=createNewtonIdentity(store,{browserFamily:'chrome'});
  const host=new EngineHost(async()=>ownedEngineConnection({executablePath:browser.path,browserFamily:'chrome',profileStore:store,identityId:identity.id,ephemeralIdentity:true}));
  let requestId=0;
  const call=async(name,args)=>{
    const reply=await handleEngineMcp(host,{jsonrpc:'2.0',id:++requestId,method:'tools/call',params:{name,arguments:args}},{signal:new AbortController().signal},{rerouteTools:true});
    const blocks=reply.result.content,value=JSON.parse(blocks.at(-1).text);
    assert.ok(!reply.result.isError,JSON.stringify(value));
    const image=blocks.find(block=>block.type==='image');
    return image?{...value,image:Buffer.from(image.data,'base64')}:value;
  };
  const size=png=>({width:png.readUInt32BE(16),height:png.readUInt32BE(20)});
  let sessionId;
  try{
    ({sessionId}=await call('browser.session.start',{url:`${base}/`}));
    let commandId=0;
    const act=action=>call('browser.act',{sessionId,command:{commandId:++commandId,action,timeoutMs:8000,observe:'none'}});
    const saved=async()=>(await call('browser.document.read',{sessionId})).observation.text.match(/Saved \d+/u)?.[0];
    const records=await call('browser.observe',{sessionId,mode:'records'});
    const saveRef=records.observation.records.find(record=>record.name==='Save').ref;

    const full=await call('browser.screenshot',{sessionId});
    const onSave=await act({kind:'click_at',captureId:full.observation.provenance.captureId,x:160,y:120});
    assert.deepEqual(onSave.steps[0].hit,{role:'button',name:'Save',ref:saveRef});
    assert.equal(onSave.steps[0].clip,undefined,'an unclipped capture has page points');
    assert.equal(await saved(),'Saved 1');

    // The innermost control wins: a checkbox inside a clickable row is the checkbox.
    const onCheckbox=await act({kind:'click_at',captureId:full.observation.provenance.captureId,x:110,y:215});
    assert.deepEqual([onCheckbox.steps[0].hit.role,onCheckbox.steps[0].hit.name],['checkbox','Select order 1001']);

    // A clipped capture takes points in its own image; page points inside its bounds land elsewhere, and say where.
    const clip={x:80,y:80,width:300,height:200};
    const clipped=await call('browser.screenshot',{sessionId,clip});
    assert.deepEqual(size(clipped.image),{width:300,height:200});
    const inClip=await act({kind:'click_at',captureId:clipped.observation.provenance.captureId,x:80,y:40});
    assert.deepEqual([inClip.steps[0].hit.role,inClip.steps[0].hit.name,inClip.steps[0].clip],['button','Saved 1',clip],'named as it was before this click');
    const pagePoint=await act({kind:'click_at',captureId:clipped.observation.provenance.captureId,x:160,y:120});
    assert.doesNotMatch(pagePoint.steps[0].hit?.name??'',/^Save/u,'a page point on a clipped capture is not the Save button');
    assert.deepEqual(pagePoint.steps[0].clip,clip);
    assert.equal(await saved(),'Saved 2');

    // A half-size capture: a quarter of the pixels, and click_at takes points of that image.
    const half=await call('browser.screenshot',{sessionId,scale:0.5});
    assert.equal(half.observation.provenance.scale,0.5);
    assert.deepEqual(size(half.image),{width:full.observation.provenance.viewport.width/2,height:full.observation.provenance.viewport.height/2});
    const onHalf=await act({kind:'click_at',captureId:half.observation.provenance.captureId,x:80,y:60});
    assert.equal(onHalf.steps[0].hit.name,'Saved 2');
    assert.equal(await saved(),'Saved 3');

    // A click that starts loading a document says so; one that does not, does not.
    assert.equal(onSave.steps[0].navigation,undefined);
    const fresh=await call('browser.screenshot',{sessionId});
    assert.equal(fresh.observation.loading,undefined,'a loaded page is not loading');
    const toNext=await act({kind:'click_at',captureId:fresh.observation.provenance.captureId,x:160,y:315});
    assert.equal(toNext.steps[0].navigation?.state,'started');
    // Chrome names the address only when it reports the request before it starts loading.
    if(toNext.steps[0].navigation.url!==undefined)assert.equal(toNext.steps[0].navigation.url,`${base}/next`);
    assert.equal(toNext.steps[0].navigation.inFrame,undefined);
    await act({kind:'wait_for',waitFor:{title:'Next'}});

    // browser.command written as act runs the action.
    const back=await call('browser.command',{sessionId,commandId:++commandId,command:{kind:'navigate',url:`${base}/`}});
    assert.equal(back.reason,'completed');assert.deepEqual(back.normalized,['browser.command with an action → browser.act']);

    // An embedded app still loading: the capture says so, and stops saying so once it has loaded.
    const home=await call('browser.screenshot',{sessionId});
    const toAdmin=await act({kind:'click_at',captureId:home.observation.provenance.captureId,x:360,y:315});
    assert.equal(toAdmin.steps[0].navigation?.state,'started');
    await act({kind:'wait_for',waitFor:{text:'Admin shell'}});
    for(const deadline=Date.now()+5000;!release&&Date.now()<deadline;)await new Promise(resolve=>setTimeout(resolve,50));
    const loading=await call('browser.screenshot',{sessionId});
    assert.equal(loading.observation.loading,true,'the app frame is still loading');
    release();
    let loaded;
    for(const deadline=Date.now()+5000;Date.now()<deadline;){
      loaded=await call('browser.screenshot',{sessionId});
      if(loaded.observation.loading===undefined)break;
      await new Promise(resolve=>setTimeout(resolve,100));
    }
    assert.equal(loaded.observation.loading,undefined,'the finished page is not loading');
  }finally{
    if(sessionId)await host.stop(sessionId).catch(()=>undefined);
    await host.close?.().catch(()=>undefined);
    release?.();server.closeAllConnections?.();server.close();root.remove();
  }
});
