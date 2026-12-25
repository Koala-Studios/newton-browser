import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import {spawn} from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import {LocalFolder,parsePictures,takePictures} from '../apps/mcp-server/src/page-pictures.ts';

const folder=t=>{const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'shots-test-')));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));return root;};
const words=text=>text.split(' ');
const size=(width,height)=>({width,height});
const pngSize=file=>{const bytes=fs.readFileSync(file);assert.equal(bytes.toString('latin1',1,4),'PNG',file);return size(bytes.readUInt32BE(16),bytes.readUInt32BE(20));};
const DOT='<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="#0a0"/></svg>';

test('the words of other tools\' picture commands say the same here',t=>{
  const cwd=folder(t);
  fs.mkdirSync(path.join(cwd,'site'));for(const name of ['a.html','b.html','site/index.html','old.png'])fs.writeFileSync(path.join(cwd,name),'x');
  const plan=text=>parsePictures(words(text),cwd),a=path.join(cwd,'a.html');
  // Playwright's command line.
  const playwright=plan('--full-page --viewport-size=390,844 --wait-for-timeout=200 --wait-for-selector=.done --color-scheme=dark https://example.com/x out/home.png');
  assert.deepEqual([playwright.sizes,playwright.full,playwright.waitMs,playwright.waitFor,playwright.dark,playwright.file],[[size(390,844)],true,200,'.done',true,path.join(cwd,'out/home.png')]);
  assert.deepEqual(playwright.pages.map(page=>page.url),['https://example.com/x']);
  // Chrome's, and workers' own scripts.
  assert.deepEqual(plan('a.html --window-size=1280,720').sizes,[size(1280,720)]);
  assert.deepEqual(plan('a.html --width 390,1440x800').sizes,[size(390,844),size(1440,800)]);
  assert.deepEqual(plan('a.html --width 390 --width 768 --height 700').sizes,[size(390,700),size(768,700)]);
  assert.deepEqual(plan('a.html --viewports phone,desktop').sizes,[size(390,844),size(1440,900)]);
  assert.equal(plan('a.html --wait 2').waitMs,2000);
  assert.equal(plan('a.html --wait 1500').waitMs,1500);
  assert.deepEqual(plan('a.html --at 0,1700 --at #prices').at,['0','1700','#prices']);
  assert.deepEqual(plan(`file://${a}?draft=1#end site`).pages.map(page=>[page.file,page.suffix]),[[a,'?draft=1#end'],[path.join(cwd,'site/index.html'),'']]);
  assert.deepEqual(plan('https://example.com /pricing localhost:3000/a').pages.map(page=>page.url),['https://example.com/','https://example.com/pricing','http://localhost:3000/a']);
  assert.deepEqual(plan('/pricing --base example.com').pages.map(page=>page.url),['https://example.com/pricing']);
  assert.deepEqual([plan('old.png a.html --sheet all.jpg').images,plan('old.png a.html --sheet all.jpg').sheet],[[path.join(cwd,'old.png')],path.join(cwd,'all.jpg')]);
  // Playwright's page.pdf and devices, Chrome's --print-to-pdf.
  const paper=text=>{const {paper:{width,height},file}=plan(text);return [Math.round(width*96),Math.round(height*96),file&&path.basename(file)];};
  assert.deepEqual([paper('a.html --pdf --format A4 --landscape'),paper('a.html --print-to-pdf=x.pdf'),paper('a.html --paper 1280x720 deck.pdf')],[[1123,794,undefined],[816,1056,'x.pdf'],[1280,720,'deck.pdf']]);
  assert.deepEqual([plan('a.html --mobile').sizes,plan('a.html --device iPhone-13').sizes,plan('a.html --width 390,1440 --mobile').sizes],[[{...size(390,844),mobile:true}],[{...size(390,844),mobile:true}],[{...size(390,844),mobile:true},size(1440,900)]]);
  assert.equal(plan('a.html --omit-background').transparent,true);
});

test('a picture command that could mean something else is refused before a browser starts',t=>{
  const cwd=folder(t);fs.mkdirSync(path.join(cwd,'pages'));for(const name of ['a.html','old.png'])fs.writeFileSync(path.join(cwd,name),'x');
  for(const text of ['','a.html --bogus','missing.html','/pricing','a.html --width wide','a.html --width','old.png','pages','ftp://example.com/','a.html --at 100 --full-page','a.html --root pages','a.html --wait .done','a.html --type gif','a.html --pdf --width 390,1440','a.html --pdf --selector p','a.html --pdf --paper wide','a.html --landscape','a.html --transparent --jpeg','a.html --pdf --out a.png'])
    assert.throws(()=>parsePictures(text?words(text):[],cwd),{code:'shots_invalid_arguments'},text);
});

test('a served folder answers its own browser only, and nothing outside it',async t=>{
  const outside=folder(t),root=folder(t);
  fs.writeFileSync(path.join(outside,'secret.txt'),'secret');fs.writeFileSync(path.join(root,'a.html'),'<p>a');fs.writeFileSync(path.join(root,'clip.mp4'),'0123456789');
  fs.mkdirSync(path.join(root,'sub'));fs.writeFileSync(path.join(root,'sub/index.html'),'<p>sub');
  let links=true;try{fs.symlinkSync(path.join(outside,'secret.txt'),path.join(root,'link.txt'));}catch{links=false;}
  const server=await LocalFolder.open(root,'token');t.after(()=>server.close());
  // A raw path, as a client that does not tidy `..` sends it.
  const get=(at,headers={cookie:'newton_browser_shots=token'},method='GET')=>new Promise((resolve,reject)=>http.request({host:'127.0.0.1',port:new URL(server.origin).port,path:at,headers,method},response=>{let body='';response.on('data',data=>{body+=data;}).on('end',()=>resolve([response.statusCode,body]));}).on('error',reject).end());
  assert.deepEqual(await get('/a.html'),[200,'<p>a']);assert.deepEqual(await get('/a'),[200,'<p>a']);assert.deepEqual(await get('/sub/'),[200,'<p>sub']);
  assert.deepEqual(await get('/clip.mp4',{cookie:'newton_browser_shots=token',range:'bytes=2-4'}),[206,'234']);
  assert.equal((await get('/a.html',{}))[0],403);assert.equal((await get('/a.html',{cookie:'newton_browser_shots=other'}))[0],403);assert.equal((await get('/a.html',undefined,'POST'))[0],405);
  const name=path.basename(outside);
  for(const at of [`/../${name}/secret.txt`,`/..%2f${name}%2fsecret.txt`,`/%2e%2e/${name}/secret.txt`,`/sub/..%2f..%2f${name}%2fsecret.txt`,...(links?['/link.txt']:[])]){const [status,body]=await get(at);assert.ok(status===403||status===404,`${at} ${status}`);assert.ok(!body.includes('secret'));}
});

test('pages are pictured whole at each width, with what loads and appears on the way down, and a failed one says why',{timeout:120_000},async t=>{
  const root=folder(t),profiles=()=>fs.readdirSync(os.tmpdir()).filter(name=>name.startsWith(`newton-browser-shots-profile-${process.pid}-`));
  fs.writeFileSync(path.join(root,'dot.svg'),DOT);
  fs.writeFileSync(path.join(root,'long.html'),`<!doctype html><style>html{scrollbar-width:none}body{margin:0}div{height:1500px;background:#eee}#late{height:200px;background:#fff}#late.seen{background:#d00000}</style><div></div><img src="dot.svg" width=40 height=40 loading=lazy style="display:block"><div id=late></div><div></div><img src="gone.png" width=40 height=40 style="display:block">
<script>new IntersectionObserver(all=>{for(const one of all)if(one.isIntersecting)late.className='seen'}).observe(late)</script>`);
  fs.writeFileSync(path.join(root,'wide.html'),'<!doctype html><style>html{scrollbar-width:none}body{margin:0}</style><p style="width:900px;height:20px">x</p><script>throw new Error("broken")</script>');
  const out=path.join(root,'out'),lines=[],refused=http.createServer();
  await new Promise(resolve=>refused.listen(0,'127.0.0.1',resolve));const port=refused.address().port;await new Promise(resolve=>refused.close(resolve));
  const plan=parsePictures(['long.html','wide.html',`http://127.0.0.1:${port}/x`,'--width','390,1000','--full-page','--out','out','--wait','50ms','--sheet'],root);
  assert.equal(await takePictures(plan,line=>lines.push(line)),false,'one page failed');
  assert.deepEqual(['long-390','long-1000','wide-390','wide-1000'].map(name=>pngSize(path.join(out,`${name}.png`)).width),[390,1000,390,1000]);
  assert.equal(pngSize(path.join(out,'long-390.png')).height,1500+40+200+1500+40);
  assert.deepEqual(fs.readdirSync(out).sort(),['long-1000.png','long-390.png','sheet.png','wide-1000.png','wide-390.png']);
  const text=lines.join('\n');
  for(const file of fs.readdirSync(out))assert.ok(text.includes(path.join(out,file)),file);
  assert.match(text,/404 \/gone\.png/);assert.match(text,/broken/);assert.match(text,/sideways.*900/);
  assert.equal(lines.filter(line=>line.startsWith('FAILED')&&line.includes(`:${port}/x`)).length,2);
  assert.deepEqual(profiles(),[],'no profile is left');
  // What only shows once it is scrolled to is in the picture: a red band and the lazy image's green, read back by the same browser.
  const again=[];fs.writeFileSync(path.join(root,'check.html'),`<!doctype html><canvas id=c></canvas><script>const i=new Image;i.onload=()=>{c.width=i.width;c.height=i.height;const g=c.getContext('2d');g.drawImage(i,0,0);const at=(x,y)=>[...g.getImageData(x,y,1,1).data].slice(0,3).join();const seen=at(20,1520)+' '+at(20,1640);if(seen!=='0,170,0 208,0,0')throw new Error('seen '+seen)};i.src='out/long-390.png'</script>`);
  assert.equal(await takePictures(parsePictures(['check.html','--out','again'],root),line=>again.push(line)),true);
  assert.equal(again.length,1,again.join('\n'));
});

test('a run whose output nobody reads to the end still takes every picture and leaves nothing',{timeout:60_000},async t=>{
  const root=folder(t);fs.writeFileSync(path.join(root,'a.html'),'<!doctype html><p>a');fs.mkdirSync(path.join(root,'tmp'));
  const run=spawn(process.execPath,[path.resolve('apps/mcp-server/src/index.ts'),'shots','a.html','--width','400,500,600,700,800','--out','out'],{cwd:root,env:{...process.env,TMPDIR:path.join(root,'tmp')},stdio:['ignore','pipe','pipe']});
  let said='';run.stderr.on('data',data=>{said+=data;});
  run.stdout.once('data',()=>run.stdout.destroy());
  assert.equal(await new Promise(resolve=>run.once('exit',resolve)),0,said);
  assert.equal(fs.readdirSync(path.join(root,'out')).length,5);
  assert.deepEqual(fs.readdirSync(path.join(root,'tmp')).filter(name=>name.startsWith('newton-browser-shots')),[]);
});

test('one element, places down the page and screens are saved at the scale asked for',{timeout:120_000},async t=>{
  const root=folder(t),lines=[],print=line=>lines.push(line);
  fs.writeFileSync(path.join(root,'a.html'),'<!doctype html><style>html{scrollbar-width:none}body{margin:0}</style><div style="height:1000px;background:#eee"></div><section id=card style="width:200px;height:100px;background:#d00000"></section><div style="height:1000px"></div>');
  const run=(...args)=>takePictures(parsePictures(['a.html','--width','400x500','--wait','10ms',...args],root),print);
  assert.equal(await run('--selector','#card','--scale','2','--out','card.png'),true);assert.deepEqual(pngSize(path.join(root,'card.png')),size(400,200));
  assert.equal(await run('--at','600','--at','#card','--out','at'),true);assert.deepEqual(fs.readdirSync(path.join(root,'at')).sort(),['a-400-1.png','a-400-2.png']);assert.deepEqual(pngSize(path.join(root,'at/a-400-2.png')),size(400,500));
  assert.equal(await run('--tiles','--out','tiles'),true);assert.deepEqual(fs.readdirSync(path.join(root,'tiles')).sort().map(name=>pngSize(path.join(root,'tiles',name)).height),[500,500,500,500,100]);
  assert.equal(await run('--selector','#gone','--out','gone'),false);assert.match(lines.at(-1),/^FAILED .*#gone/);
});

test('a page as a phone shows it, a PDF at its own page size, and one with nothing behind it',{timeout:120_000},async t=>{
  const root=folder(t),out=path.join(root,'out'),run=async args=>{const lines=[];assert.equal(await takePictures(parsePictures([...args,'--out',out,'--wait','0'],root),line=>lines.push(line)),true,lines.join('\n'));return lines.join('\n');};
  fs.writeFileSync(path.join(root,'phone.html'),`<!doctype html><meta name=viewport content="width=device-width"><body style="margin:0"><div id=a style="height:50px"></div><script>if(innerWidth===390&&navigator.maxTouchPoints&&/Mobile/.test(navigator.userAgent)&&matchMedia('(hover:none)').matches)a.style.width='123px'</script>`);
  fs.writeFileSync(path.join(root,'desk.html'),'<!doctype html><body style="margin:0"><div id=a style="width:490px;height:98px;background:red"></div>');
  fs.writeFileSync(path.join(root,'deck.html'),'<!doctype html><style>@page{size:1280px 720px;margin:0}body{margin:0}p{margin:0;height:720px;break-after:page}</style><p>1<p>2<p>3');
  const [phone,deck,clear]=await Promise.all([run(['phone.html','desk.html','--mobile','--selector','#a']),run(['deck.html','--pdf']),run(['desk.html','--transparent','--width','600x200'])]);
  assert.deepEqual(pngSize(path.join(out,'phone-390.png')),size(123,50));
  // A page made without a phone in mind is laid out 980 wide and shown at 390.
  assert.match(phone,/laid out 980 wide/u);assert.deepEqual(pngSize(path.join(out,'desk-390.png')),size(195,39));
  assert.match(deck,/deck\.pdf  3 pages/u);assert.match(fs.readFileSync(path.join(out,'deck.pdf'),'latin1'),/MediaBox\s*\[0 0 960 540\]/u);
  assert.match(clear,/desk-600\.png/u);assert.equal(fs.readFileSync(path.join(out,'desk-600.png'))[25],6,'a PNG with transparency');
});

test('a page that keeps taking another document is looked at again until what was waited for is there',{timeout:60_000},async t=>{
  const root=folder(t),lines=[],began=performance.now();
  // Longer than the wait for a page to stop loading, so that the looks fall between its documents.
  const server=http.createServer((_request,response)=>{response.setHeader('content-type','text/html');
    response.end(performance.now()-began<8_500?'<!doctype html><title>Again</title><script>onload=()=>location.replace("/?"+Math.random())</script>':'<!doctype html><p id="ready">Here</p>');});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>{server.closeAllConnections();server.close();});
  const plan=parsePictures([`http://127.0.0.1:${server.address().port}/`,'--wait-for','#ready','--width','390,500,600,700','--out','out','--wait','50ms'],root);
  assert.equal(await takePictures(plan,line=>lines.push(line)),true,lines.join('\n'));
});
