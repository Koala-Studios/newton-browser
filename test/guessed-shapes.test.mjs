import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {EngineError,parseEngineCommand} from '../apps/mcp-server/node_modules/@newton-browser/core/dist/index.js';
import {handleEngineMcp} from '../apps/mcp-server/src/engine-mcp.ts';
import {normalizeToolArguments} from '../apps/mcp-server/src/argument-normalization.ts';
import {keyDescriptor} from '../packages/driver/src/key-description.ts';
import {SessionDiagnostics} from '../packages/driver/src/session-diagnostics.ts';

const ref={kind:'ref',ref:'e12'},other={kind:'ref',ref:'e13'},at={captureId:'c3',x:10,y:20},click={kind:'click',target:ref};
const press=(...keys)=>({kind:'press',keys}),seq=(...steps)=>({kind:'sequence',steps}),named=(role,name,exact)=>({kind:'semantic',role,name,exact});
const act=(action,command={})=>normalizeToolArguments('browser.act',{sessionId:'s',command:{commandId:1,action,...command}});
/** Each guess runs as the expected action, says so, and a second reading changes nothing: a host that reads the arguments
 * once to check them runs the same thing it checked. */
function runs(cases){
  for(const [guess,expected] of cases){
    const {args,normalized}=act(guess);
    const parsed=JSON.parse(JSON.stringify(parseEngineCommand(args.command).action));
    assert.deepEqual(parsed,JSON.parse(JSON.stringify(parseEngineCommand({commandId:1,action:expected}).action)),JSON.stringify(guess));
    assert.ok(normalized.length,`says what it read: ${JSON.stringify(guess)}`);
    assert.deepEqual(normalizeToolArguments('browser.act',args).args,args,`stable: ${JSON.stringify(guess)}`);
  }
}
const context={signal:new AbortController().signal};
/** What a call through the server reaches, or how it is refused. */
async function call(name,args,options={rerouteTools:true},latestPicture={captureId:'c9',pageId:'p',inView:false}){
  const reached=[];
  const session={nextCommandId:7,latestPicture,pictureHint:()=>undefined,command:()=>({}),observe:async given=>{reached.push({tool:'observe',...given});return {state:'available',nodes:[]};},
    submit:async raw=>{reached.push(parseEngineCommand(raw));return {sessionId:'s',commandId:7,state:'finished',reason:'completed',dispatch:'acknowledged',postcondition:{state:'not_requested'},nextCommandId:8,page:{pageId:'p',frameId:'p',documentGeneration:1},steps:[],observation:{state:'none'}};}};
  const host={session:()=>session,screenshot:async()=>{reached.push({tool:'screenshot'});return {state:'unavailable',errorCode:'fixture'};},consoleRecords:async(_id,given)=>{reached.push({tool:'console',...given});return {entries:[]};},networkRecords:async(_id,given)=>{reached.push({tool:'network',...given});return {entries:[]};}};
  const reply=await handleEngineMcp(host,{id:1,method:'tools/call',params:{name,arguments:args}},context,options);
  return {reached:reached[0],answer:reply.result?JSON.parse(reply.result.content.at(-1).text):reply.error};
}
const command=(action,extra={})=>({sessionId:'s',command:{commandId:7,action,...extra}});

test('Claude browser and computer calls run as what they say',()=>runs([
  [{action:'left_click',ref:'e12'},click],[{kind:'left_click',target:{type:'ref',ref:'e12'}},click],[{name:'computer',input:{action:'left_click',ref:'e12'}},click],
  [{action:'left_click',ref:'e12',action_summary:'Opens the menu'},click],[{action:'triple_click',ref:'e12'},{...click,clickCount:3}],
  [{action:'left_click',coordinate:[10,20],captureId:'c3'},{kind:'click_at',...at}],[{kind:'left_click',target:{type:'coordinate',x:10,y:20},captureId:'c3'},{kind:'click_at',...at}],[{kind:'mouse_move',coordinate:[10,20],captureId:'c3'},{kind:'move',...at}],
  [{action:'type',text:'hello'},{kind:'press',text:'hello'}],[{action:'scroll',scroll_direction:'down',scroll_amount:5},{kind:'scroll',x:0,y:500}],[{action:'scroll',coordinate:[10,20],scroll_direction:'up',scroll_amount:3,captureId:'c3'},{kind:'scroll',x:0,y:-300,at}],
  [{action:'scroll_to',ref:'e12'},{kind:'scroll',target:ref}],[{kind:'form_input',ref:'e12',value:'a'},{kind:'fill',target:ref,value:'a'}],[{kind:'form_input',ref:'e12',value:false},{kind:'uncheck',target:ref}],[{kind:'form_input',ref:'e12',value:7},{kind:'fill',target:ref,value:'7'}],
  [{kind:'file_upload',ref:'e12',paths:['/a.png']},{kind:'set_files',target:ref,files:['/a.png']}],[{kind:'resize_window',width:390,height:844},{kind:'resize',width:390,height:844}],
  [{kind:'navigate',url:'back'},{kind:'back'}],[{kind:'navigate',url:'example.com/a'},{kind:'navigate',url:'https://example.com/a'}],[{kind:'navigate',url:'localhost:3000/a'},{kind:'navigate',url:'http://localhost:3000/a'}],
]));

// 0.8.3 typed "cmd+a" into the field, and waited 2 ms.
test('a key action presses its keys, and a duration is in seconds',()=>{
  runs([
    [{kind:'key',text:'cmd+a'},press('cmd','a')],[{type:'key',text:'ctrl+shift+Enter'},press('ctrl','shift','Enter')],[{kind:'key',text:'Backspace Backspace'},seq(press('Backspace'),press('Backspace'))],[{kind:'key',text:'ArrowDown',repeat:3},seq(...Array(3).fill(press('ArrowDown')))],
    [{type:'keypress',keys:['CTRL','A']},press('CTRL','a')],[{kind:'press',keys:['Meta+a']},press('Meta','a')],[{kind:'press',keys:['Control++']},press('Control','+')],
    [{kind:'wait',duration:2},{kind:'wait_for',ms:2000}],[{kind:'wait',time:3},{kind:'wait_for',ms:3000}],[{kind:'wait',duration:1500},{kind:'wait_for',ms:1500}],[{kind:'wait_for',text:'Saved',time:5},{kind:'wait_for',text:'Saved',timeoutMs:5000}],[{type:'wait'},{kind:'wait_for',state:'settled'}],
  ]);
  // Text to type stays text, and a number that could be either unit is not guessed.
  assert.deepEqual(act({kind:'press',text:'cmd+a'}).normalized,[]);
  assert.deepEqual(act({kind:'press',keys:['Control','Shift','A']}).normalized,[]);
  for(const action of [{kind:'wait',duration:120},{kind:'key',text:'Down',repeat:80}])assert.throws(()=>parseEngineCommand(act(action).args.command),JSON.stringify(action));
  for(const [given,key] of [['ctrl','Control'],['CMD','Meta'],['super','Meta'],['Page_Down','PageDown'],['BackSpace','Backspace'],['ESC','Escape'],['ARROWUP','ArrowUp'],['f5','F5'],['space','Space'],['A','A']])assert.equal(keyDescriptor(given).key,key,given);
});

test('held keys, the other buttons, drags along points and closing a tab run as other tools write them',()=>{
  const path=[{x:1,y:2},{x:3,y:4}],drag={kind:'drag',captureId:'c3',path};
  runs([[{action:'left_click',ref:'e12',text:'shift'},{...click,modifiers:['Shift']}],[{action:'left_click',ref:'e12',modifiers:'ctrl+shift'},{...click,modifiers:['Control','Shift']}],[{kind:'browser_click',target:'e12',modifiers:['Alt']},{...click,modifiers:['Alt']}],
    [{type:'click',button:'right',x:10,y:20,keys:['CMD'],captureId:'c3'},{kind:'click_at',button:'right',modifiers:['Meta'],...at}],[{action:'right_click',coordinate:[10,20],captureId:'c3'},{kind:'click_at',button:'right',...at}],
    [{action:'left_click_drag',start_coordinate:[1,2],coordinate:[3,4],captureId:'c3'},drag],[{type:'drag',path,captureId:'c3'},drag],[{type:'drag',path:[[1,2],[3,4]],captureId:'c3'},drag],[{kind:'browser_mouse_drag_xy',startX:1,startY:2,endX:3,endY:4,captureId:'c3'},drag],
    [{kind:'close_tab'},{kind:'close_page'}]]);
});

// Refused five times on 2026-12-24, each time costing a turn.
test('a pause takes keepWaiting, and never ends as timed out for its own length',()=>{
  runs([[{kind:'wait_for',state:'settled',keepWaiting:true},{kind:'wait_for',state:'settled'}]]);
  const read=(action,extra)=>parseEngineCommand(act(action,extra).args.command);
  assert.deepEqual(read({kind:'wait_for',ms:14000,keepWaiting:true}).action.waitFor,{ms:14000,keepWaiting:true});
  assert.deepEqual(read({kind:'wait_for',ms:14000,keepWaiting:false}).action.waitFor,{ms:14000});
  assert.equal(read({kind:'wait_for',ms:120000},{timeoutMs:120000}).action.waitFor.ms,115000);
  assert.equal(read({kind:'wait_for',ms:20000},{timeoutMs:20000}).timeoutMs,30000);
  assert.equal(read({kind:'wait_for',ms:20000},{timeoutMs:25000}).timeoutMs,25000);
  // Beside a condition, ms is how long to wait for it at the most.
  assert.deepEqual(read({kind:'wait_for',text:'Saved',ms:500}).action.waitFor,{text:'Saved',timeoutMs:500});
  assert.deepEqual(read({kind:'click',target:ref,waitFor:{state:'settled',ms:2000}}).action.waitFor,{state:'settled',timeoutMs:2000});
});

test('Playwright MCP calls run as what they say',()=>runs([
  [{kind:'browser_click',element:'Save button',ref:'e12'},click],[{kind:'browser_click',element:'Save button',target:'e12',doubleClick:true},{...click,clickCount:2}],[{kind:'click',target:'ref=e12'},click],[{kind:'click',target:'@e12'},click],
  [{kind:'browser_type',element:'Search',ref:'e12',text:'a',submit:true},seq({kind:'type',target:ref,value:'a'},{kind:'press',target:ref,keys:['Enter']})],
  [{kind:'browser_fill_form',fields:[{name:'Email',type:'textbox',target:'e12',value:'a'},{name:'Terms',type:'checkbox',target:'e13',value:'true'},{name:'Size',type:'combobox',ref:'e13',value:'L'}]},seq({kind:'fill',target:ref,value:'a'},{kind:'check',target:other},{kind:'select',target:other,value:'L'})],
  [{kind:'browser_drag',startElement:'a',startRef:'e12',endElement:'b',endRef:'e13'},{kind:'drag',target:ref,to:other}],[{kind:'browser_drag',startTarget:'e12',endTarget:'e13'},{kind:'drag',target:ref,to:other}],
  [{kind:'browser_wait_for',textGone:'Loading'},{kind:'wait_for',text:'Loading',state:'hidden'}],[{kind:'browser_navigate_back'},{kind:'back'}],[{kind:'browser_handle_dialog',accept:true,promptText:'x'},{kind:'dialog_accept',promptText:'x'}],[{kind:'browser_handle_dialog',accept:false},{kind:'dialog_dismiss'}],
  [{kind:'browser_mouse_wheel',deltaX:0,deltaY:400},{kind:'scroll',x:0,y:400}],[{kind:'waitForTimeout',timeout:500},{kind:'wait_for',ms:500}],
]));

test('a Playwright selector that says only a role and a text is that element; any other is refused before input',async()=>{
  runs([
    [{kind:'click',target:{kind:'selector',selector:"button:has-text('Save')"}},{kind:'click',target:named('button','Save',false)}],[{kind:'click',selector:'div[role="button"]:has-text("Add")'},{kind:'click',target:named('button','Add',false)}],[{kind:'click',selector:'a:text-is("Home")'},{kind:'click',target:named('link','Home',true)}],
    [{kind:'click',selector:'role=button[name="Save"]'},{kind:'click',target:named('button','Save',true)}],[{kind:'click',selector:'text=Save'},{kind:'click',target:named('control','Save',false)}],[{kind:'wait_for',selector:'text=Saved'},{kind:'wait_for',text:'Saved'}],
    [{kind:'click',target:'button.primary'},{kind:'click',target:{kind:'selector',selector:'button.primary'}}],
  ]);
  for(const selector of ['#main button:has-text("Save")','xpath=//a','li >> nth=2','div:has-text("Save")']){
    const {reached,answer}=await call('browser.act',command({kind:'click',selector}));
    assert.equal(reached,undefined,selector);assert.match(answer.detail,/is not valid CSS.*"kind":"semantic"/u);
  }
  // What is quoted is an attribute's value, and these are CSS.
  for(const selector of ['a[title="x >> y"]','input[name="text="]','li:first-child > a','p:not(.a)'])assert.deepEqual(act({kind:'click',target:{kind:'selector',selector}}).normalized,[]);
  for(const selector of ['a[title="x >> y"]',"[aria-label=':visible']",'li:first-child > a'])assert.equal(parseEngineCommand(act({kind:'click',target:{kind:'selector',selector}}).args.command).action.target.selector,selector);
});

test('OpenAI computer calls run as what they say',()=>runs([
  [{type:'click',button:'left',x:10,y:20,captureId:'c3'},{kind:'click_at',...at}],[{type:'scroll',x:10,y:20,scroll_x:0,scroll_y:500,captureId:'c3'},{kind:'scroll',x:0,y:500,at}],[{kind:'scroll',x:10,y:20,scrollX:0,scrollY:-500,captureId:'c3'},{kind:'scroll',x:0,y:-500,at}],[{type:'scroll',scroll_x:0,scroll_y:500},{kind:'scroll',x:0,y:500}],
]));

test('a batch of tool calls is one sequence, and the screenshot that ends it comes with the receipt',async()=>{
  const batch={kind:'browser_batch',actions:[{name:'navigate',input:{url:'https://a.co/'}},{name:'computer',input:{action:'left_click',ref:'e12'}},{name:'computer',input:{action:'key',text:'Return'}},{name:'computer',input:{action:'screenshot'}}]};
  const {reached}=await call('browser.act',command(batch));
  assert.equal(reached.observe,'screenshot');
  assert.deepEqual(reached.action.steps.map(step=>step.kind),['navigate','click','press']);
  // An upload is named as one at the first reading, where an embedding host checks its files, never at a later one.
  for(const upload of [{upload:{ref:'e12',paths:['/a.png']}},{name:'file_upload',input:{ref:'e12',paths:['/a.png']}},{kind:'batch',actions:[{browser_file_upload:{ref:'e12',paths:['/a.png']}},{kind:'reload'}]}]){
    const action=act(upload).args.command.action;
    assert.equal((action.steps?.[0]??action).kind,'set_files',JSON.stringify(upload));
  }
  // Beside the session, without the command around it.
  for(const args of [{sessionId:'s',commandId:7,actions:batch.actions},{session_id:'s',command_id:7,action:batch}])assert.equal((await call('browser.act',args)).reached.action.steps.length,3,JSON.stringify(Object.keys(args)));
  for(const args of [{sessionId:'s',commandId:7,action:'left_click',ref:'e12'},{sessionId:'s',command:{commandId:7,kind:'click',target:ref}}])assert.deepEqual(JSON.parse(JSON.stringify((await call('browser.act',args)).reached.action)),click);
  // A picture in the middle, or against what the command asked for, is not dropped.
  for(const [action,extra] of [[seq({kind:'screenshot'},{kind:'reload'})],[seq({kind:'reload'},{kind:'screenshot'}),{observe:'none'}]]){
    const {reached:none,answer}=await call('browser.act',command(action,extra));
    assert.equal(none,undefined);assert.match(answer.detail,/^Step \d: A read is a call of its own, browser\.screenshot;.*observe: "screenshot"/u);
  }
});

// Dec 12 to 22, Codex: a wait written with the kind of thing it waits for, positions asked for with a query, a clean browser.
test('what Codex sessions typed runs, or says the call to send',async()=>{
  runs([
    [{kind:'click',target:ref,waitFor:{kind:'text',text:'Saved'}},{...click,waitFor:{text:'Saved'}}],[{kind:'wait_for',condition:{kind:'url',url:'/done'}},{kind:'wait_for',url:'/done'}],
    [{kind:'click',ref:'e12',snapshotId:'s3'},{kind:'click',target:{...ref,snapshotId:'s3'}}],
  ]);
  // A kind that no field explains stays refused.
  assert.throws(()=>parseEngineCommand(act({kind:'click',target:ref,waitFor:{kind:'text',value:'Saved'}}).args.command));
  for(const args of [{url:'https://a.co/',clean:true},{mode:'owned',url:'https://a.co/',clean:true}])assert.equal(normalizeToolArguments('browser.session.start',args).args.clean,undefined);
  for(const args of [{url:'https://a.co/',clean:true,sourceId:'client'},{mode:'existing',clean:true}])assert.equal(normalizeToolArguments('browser.session.start',args).args.clean,true,'not dropped where it would say something else');
  assert.match((await call('browser.observe',{sessionId:'s',mode:'geometry',query:{text:'Save'}})).answer.detail,/"mode":"geometry","scope":\{"kind":"ref"/u);
  const at={x:10,y:20},scroll={kind:'scroll',x:0,y:300,at};
  assert.match((await call('browser.act',command(scroll))).answer.detail,/\{"kind":"scroll","x":0,"y":300,"at":\{"captureId":"c9","x":10,"y":20\}\}/u,'the refusal keeps how far and where apart');
  assert.deepEqual((await call('browser.act',command(scroll),undefined,{captureId:'c9',pageId:'p',inView:true})).reached.action.at,{captureId:'c9',...at});
});

test('reads take other tools\' names and arguments',async()=>{
  assert.deepEqual((await call('browser.observe',{sessionId:'s',query:'Add to cart',filter:'interactive'})).reached.query,{text:'Add to cart'});
  const scoped=(await call('browser.observe',{sessionId:'s',ref_id:'e12',max_chars:90000})).reached;
  assert.deepEqual([scoped.scope,scoped.maxBytes],[ref,65536]);
  assert.equal((await call('browser.console',{sessionId:'s',onlyErrors:true})).reached.level,'error');
  assert.equal((await call('browser.network',{sessionId:'s',filter:'/api/'})).reached.urlPattern,'/api/');
  for(const [name,tool] of [['browser_screenshot','screenshot'],['mcp__newton-browser__browser_document_read','observe'],['browser_snapshot','observe'],['get_page_text','observe']])assert.equal((await call(name,{sessionId:'s'})).reached.tool,tool,name);
  assert.equal((await call('browser.act',command({action:'screenshot'}))).reached.tool,'screenshot');
  assert.deepEqual(JSON.parse(JSON.stringify((await call('browser_click',{sessionId:'s',commandId:7,ref:'e12'})).reached.action)),click);
  // An embedding host checks each tool by its own policy: there a name or an action never becomes another tool.
  for(const [name,args] of [['browser_click',{sessionId:'s',commandId:7,ref:'e12'}],['browser.act',command({action:'screenshot'})]])assert.equal((await call(name,args,{})).reached,undefined,name);
  assert.match((await call('browser_explode',{sessionId:'s'})).answer.message,/Tools: .*browser\.act/u);
});

test('a point with no picture named is on the latest one of the page in view, as in the tools it comes from',async()=>{
  const inView={captureId:'c9',pageId:'p',inView:true},point={captureId:'c9',x:10,y:20};
  for(const [action,expected] of [
    [{action:'left_click',coordinate:[10,20]},{kind:'click_at',...point}],[{type:'click',x:10,y:20},{kind:'click_at',...point}],[{action:'double_click',coordinate:[10,20]},{kind:'click_at',...point,clickCount:2}],
    [{action:'mouse_move',coordinate:[10,20]},{kind:'move',...point}],[{type:'scroll',x:10,y:20,scroll_x:0,scroll_y:500},{kind:'scroll',x:0,y:500,at:point}],
    [{kind:'scroll',x:0,y:500},{kind:'scroll',x:0,y:500}],
  ]){
    const {reached,answer}=await call('browser.act',command(action),undefined,inView);
    assert.deepEqual(JSON.parse(JSON.stringify(reached?.action??answer)),JSON.parse(JSON.stringify(parseEngineCommand({commandId:1,action:expected}).action)),JSON.stringify(action));
  }
  const told=await call('browser.act',command({action:'left_click',coordinate:[10,20]}),undefined,inView);
  assert.match(JSON.stringify(told.answer),/latest screenshot, c9/u);
  // One of another page, or of a part of the page, may not be the one meant.
  assert.equal((await call('browser.act',command({action:'left_click',coordinate:[10,20]},{pageId:'q'}),undefined,inView)).reached,undefined);
  assert.equal((await call('browser.act',command({action:'left_click',coordinate:[10,20]}))).reached,undefined);
  // An embedding host's model is told, as before.
  assert.equal((await call('browser.act',command({action:'left_click',coordinate:[10,20]}),{},inView)).reached,undefined);
});

test('a guess with no single meaning is refused with the call to send',async()=>{
  for(const [action,said] of [
    [{action:'left_click',coordinate:[10,20]},/captureId \(the latest is c9\): \{"kind":"click_at","captureId":"c9","x":10,"y":20\}/u],
    [{type:'scroll',x:10,y:20,scroll_x:0,scroll_y:500},/\{"kind":"scroll","x":0,"y":500,"at":\{"captureId":"c9","x":10,"y":20\}\}/u],
    [seq({kind:'reload'},{kind:'click',x:1,y:2}),/^Step 2: A point is read from a screenshot/u],
    [{action:'left_click',ref:'e12',modifiers:'hyper'},/modifiers are keys held/u],[{action:'left_click',ref:'e12',text:'some words'},/modifiers are keys held/u],
    [{action:'left_click_drag',start_coordinate:[1,2],coordinate:[3,4]},/needs that screenshot's captureId.*"path":\[\{"x":1,"y":2\},\{"x":3,"y":4\}\]/u],
    [{kind:'browser_evaluate',function:'()=>1'},/No action runs page script/u],[{kind:'browser_tabs',action:'new'},/browser\.pages\.list/u],[{kind:'hold_key',text:'a',duration:1},/not held/u],
    [{kind:'click',element:'Save button'},/only describes/u],[{kind:'select',ref:'e12',values:['a','b']},/one option/u],[{kind:'navigate',url:'/cart'},/https:\/\/example\.com\/cart/u],
  ]){
    const {reached,answer}=await call('browser.act',command(action));
    assert.equal(reached,undefined,JSON.stringify(action));assert.match(answer.detail,said,JSON.stringify(action));assert.equal(answer.nextCommandId,7);
  }
  assert.match((await call('browser.screenshot',{sessionId:'s',region:[10,20,110,70]})).answer.detail,/"clip":\{"x":10,"y":20,"width":100,"height":50\}/u);
  // The default mode needs an address, not a mode.
  const start=await handleEngineMcp({start:async()=>{throw new EngineError('invalid_arguments');}},{id:1,method:'tools/call',params:{name:'browser.session.start',arguments:{}}},context);
  assert.equal(JSON.parse(start.result.content.at(-1).text).field,'arguments.url');
});

test('console and network patterns take alternatives and wildcards, as well as plain text',()=>{
  const diagnostics=new SessionDiagnostics(),entry=(text,index)=>({pageId:'p',level:'log',text,at:String(index)});
  diagnostics.console=['Failed to load','A warning','plain a|b'].map(entry);
  const texts=pattern=>diagnostics.readConsole({pattern,limit:10}).entries.map(item=>item.text);
  assert.deepEqual(texts('failed|warning'),['Failed to load','A warning']);assert.deepEqual(texts('fail.*load'),['Failed to load']);assert.deepEqual(texts('a|b'),['Failed to load','A warning','plain a|b']);assert.deepEqual(texts('load failed'),[]);assert.deepEqual(texts('|'),['plain a|b']);
  for(const [id,url] of [['1','https://a.co/api/users?x=1'],['2','https://a.co/a.js']])diagnostics.network.set(id,{requestId:id,pageId:'p',method:'GET',url,at:id});
  const ids=urlPattern=>diagnostics.readNetwork({urlPattern,limit:10}).entries.map(item=>item.requestId);
  assert.deepEqual(ids('**/api/*'),['1']);assert.deepEqual(ids('/api/.*users|\\.js$'),['1','2']);assert.deepEqual(ids('users?x'),['1']);
});

test('the command line takes a tool by its shown name, arguments as flags, and answers what it does not know',{timeout:60_000},async()=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'nb-cli-')),entry=path.resolve(import.meta.dirname,'../apps/mcp-server/src/index.ts');
  const run=(...args)=>new Promise(resolve=>{const child=execFile(process.execPath,[entry,...args],{env:{...process.env,NEWTON_BROWSER_CONFIG_DIR:directory},timeout:15_000},(error,stdout,stderr)=>resolve({code:error?error.code??'killed':0,stdout,stderr}));child.stdin.end();});
  try{
    const [unknown,refused,help,version,tools,tool,flags,direct]=await Promise.all([run('frobnicate','https://example.com'),run('source','list'),run('call','--help'),run('version'),run('tools'),run('tools','browser_act'),run('call','browser_observe','--session-id','s1','--query','{"text":"Save"}'),run('screenshot','{"sessionId":"s1"}')]);
    assert.equal(unknown.code,1);assert.match(unknown.stderr,/^unknown_command: frobnicate[\s\S]*newton-browser call <tool>/u);
    assert.equal(refused.code,1);assert.match(refused.stderr,/^source_invalid_arguments[\s\S]*newton-browser source status --id/u);
    assert.equal(help.code,0);assert.match(help.stdout,/newton-browser call <tool>/u);
    assert.match(version.stdout,/^\d+\.\d+\.\d+/u);assert.match(tools.stdout,/^browser\.act {2}/mu);assert.equal(JSON.parse(tool.stdout).name,'browser.act');
    // Both are understood as calls: only the bridge is missing.
    for(const result of [flags,direct]){assert.equal(result.code,1);assert.match(result.stderr,/^bridge_not_running/u);}
  }finally{await rm(directory,{recursive:true,force:true});}
});

test('a Playwright locator names its target, and one that says more is left to be refused',()=>{
  const sem=(role,name,exact=false)=>({kind:'semantic',role,name,exact});
  for(const [written,meant] of [["getByRole('button', { name: 'Save' })",sem('button','Save')],['page.getByRole("link", { name: /log in/i })',sem('link','log in')],["getByText('Total', { exact: true })",sem('control','Total',true)],["getByLabel('Email')",sem('control','Email')],["getByTestId('row-1')",{kind:'selector',selector:'[data-testid="row-1"]'}],["locator('#a > b')",{kind:'selector',selector:'#a > b'}]])
    assert.deepEqual(parseEngineCommand(act({kind:'click',target:written}).args.command).action.target,meant,written);
  for(const written of ["getByRole('button').first()","getByRole('button', { name: /^a.*b/ })"])assert.throws(()=>parseEngineCommand(act({kind:'click',target:written}).args.command),undefined,written);
});

test('one account may be given without a list',()=>{
  const start=account=>normalizeToolArguments('browser.session.start',{url:'https://admin.example.com/store/acme',account}).args.account;
  const one={url:'https://admin.example.com/store/acme'};
  assert.deepEqual(start(one),[one]);assert.deepEqual(start([one]),[one]);
});
