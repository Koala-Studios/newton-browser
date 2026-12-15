import test from 'node:test';
import assert from 'node:assert/strict';
import {EngineError} from '../packages/core/src/index.ts';
import {EngineHost} from '../apps/mcp-server/src/browser-runtime/engine-host.ts';
import {handleEngineMcp} from '../apps/mcp-server/src/engine-mcp.ts';
import {normalizeToolArguments} from '../apps/mcp-server/src/argument-normalization.ts';

const context={signal:new AbortController().signal};
const text=reply=>JSON.parse(reply.result.content.at(-1).text);

// Clients that cannot show a root oneOf merge session.start's modes; the merged schema listed owned-only fields such as
// viewport for mode existing, which then refused them without saying why (Dec 8 2026, Docket #725).
test('session.start says which mode takes each field, existing mode takes timeoutMs, and a wrong-mode field names its mode',async()=>{
  const catalog=await handleEngineMcp({},{id:1,method:'tools/list',params:{}},context);
  const schema=catalog.result.tools.find(tool=>tool.name==='browser.session.start').inputSchema;
  for(const key of ['url','sourceId','viewport','locale','timezone','collect'])assert.match(schema.properties[key].description,/^Mode owned only\./u,key);
  for(const key of ['connectionId','target'])assert.match(schema.properties[key].description,/^Mode existing only\./u,key);
  assert.equal(schema.properties.timeoutMs.description,'Start budget; default 30000.','both modes take a start budget');
  assert.equal(schema.properties.mode.description,undefined);

  const requests=[];
  const host=new EngineHost(async()=>{throw new Error('owned unused');},async input=>{requests.push(input);throw new EngineError('adapter_unavailable');});
  const start=args=>handleEngineMcp(host,{id:2,method:'tools/call',params:{name:'browser.session.start',arguments:args}},context);
  const target={kind:'new_tab',url:'https://example.com/',instanceId:'instance-1'};
  const timed=text(await start({mode:'existing',connectionId:'existing_0123456789abcdef01234567',target,timeoutMs:45000}));
  assert.notEqual(timed.errorCode,'invalid_arguments',JSON.stringify(timed));
  assert.equal(requests.length,1,'the start reached the existing-browser connection');

  const viewport=text(await start({mode:'existing',target,viewport:{width:1440,height:900}}));
  assert.equal(viewport.errorCode,'invalid_arguments');
  assert.match(viewport.detail,/^viewport is for mode owned; in mode existing .*browser\.act resize/u);
  const url=text(await start({mode:'existing',url:'https://example.com/',target}));
  assert.match(url.detail,/^url is for mode owned; .*new_tab/u);
  const owned=text(await start({url:'https://example.com/',connectionId:'existing_0123456789abcdef01234567'}));
  assert.match(owned.detail,/^connectionId is for mode existing/u);
  assert.equal(requests.length,1,'refused starts never connect');
});

// After a context summary an agent writes calls from memory of other browser tools (Docket #727).
test('browser.command carrying an action runs it as browser.act, and says so',async()=>{
  const wrapped=normalizeToolArguments('browser.command',{sessionId:'s1',commandId:44,command:{kind:'navigate',url:'https://example.com/'}});
  assert.equal(wrapped.tool,'browser.act');
  assert.deepEqual(wrapped.args,{sessionId:'s1',command:{action:{kind:'navigate',url:'https://example.com/'},commandId:44}});
  assert.deepEqual(wrapped.normalized,['browser.command with an action → browser.act']);
  const action=normalizeToolArguments('browser.command',{sessionId:'s1',commandId:3,action:{type:'click',target:'e4'},timeoutMs:'5000'});
  assert.equal(action.tool,'browser.act');
  assert.deepEqual(action.args,{sessionId:'s1',command:{action:{kind:'click',target:{kind:'ref',ref:'e4'}},commandId:3,timeoutMs:5000}});
  const whole=normalizeToolArguments('browser.command',{sessionId:'s1',command:{commandId:5,action:{kind:'reload'}}});
  assert.deepEqual([whole.tool,whole.args],['browser.act',{sessionId:'s1',command:{commandId:5,action:{kind:'reload'}}}]);
  for(const args of [{sessionId:'s1',commandId:4},{sessionId:'s1',commandId:4,cancel:true},{sessionId:'s1',commandId:4,cancel:true,command:{kind:'reload'}}])
    assert.equal(normalizeToolArguments('browser.command',args).tool,undefined,JSON.stringify(args));

  const submitted=[];
  const session={nextCommandId:44,submit:async command=>{submitted.push(command);return {sessionId:'s1',commandId:44,state:'finished',reason:'completed',dispatch:'acknowledged',postcondition:{state:'not_requested'},nextCommandId:45,page:{pageId:'p',frameId:'p',documentGeneration:1},steps:[],observation:{state:'none'}};},
    command:()=>({commandId:44,state:'finished'})};
  const host={session:()=>session};
  const call=options=>handleEngineMcp(host,{id:3,method:'tools/call',params:{name:'browser.command',arguments:{sessionId:'s1',commandId:44,command:{kind:'navigate',url:'https://example.com/'}}}},context,options);
  const rerouted=text(await call({rerouteTools:true}));
  assert.equal(rerouted.reason,'completed');assert.deepEqual(rerouted.normalized,['browser.command with an action → browser.act']);
  assert.deepEqual(submitted,[{action:{kind:'navigate',url:'https://example.com/'},commandId:44}]);
  // An embedding host checks each tool by its own policy, so the engine never turns its browser.command into an action.
  const embedded=await call({});
  assert.equal(embedded.result.isError,true);assert.equal(text(embedded).errorCode,'invalid_arguments');
  assert.equal(submitted.length,1);
});

test('screenshot takes scale from 0.1 to 1',async()=>{
  const calls=[];
  const host={session:()=>({nextCommandId:1}),screenshot:async(_id,options)=>{calls.push(options.options);return {state:'unavailable',errorCode:'fixture'};}};
  const call=args=>handleEngineMcp(host,{id:4,method:'tools/call',params:{name:'browser.screenshot',arguments:{sessionId:'s',...args}}},context);
  for(const scale of [0.5,0.1,1])assert.equal((await call({scale})).result.isError,undefined);
  assert.deepEqual(calls.map(options=>options.scale),[0.5,0.1,undefined]);
  for(const scale of [0,0.05,1.5,'0.5',NaN])assert.equal((await call({scale})).result.isError,true,String(scale));
  assert.equal(calls.length,3);
});
