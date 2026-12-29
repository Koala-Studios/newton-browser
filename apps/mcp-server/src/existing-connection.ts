import {connectNative} from './native-client.ts';
import {existingPageConnection} from './existing-page-family.ts';
import {createHash} from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs/promises';
import {encodeEngineResult,redactText} from '@newton-browser/core';
import type {EngineConnection} from '@newton-browser/driver/connection';
import {HOST_FAILURE} from './native-endpoint.ts';

export type ExistingDiscovery={mode:'existing';available:boolean;trust:'untrusted_page_content';connectionId?:string;instanceId?:string;tabs:{tabId:number;title:string;url:string;claimed:boolean}[];incomplete:boolean;errorCode?:string;detail?:string;connections?:ExistingDiscovery[]};
export const existingConnectionId=(advertisement:string)=>'existing_'+createHash('sha256').update(path.resolve(advertisement)).digest('hex').slice(0,24);
export async function nativeAdvertisements(directory:string):Promise<string[]>{
  let stat;try{stat=await fs.lstat(directory);}catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return [];throw error;}
  if(!stat.isDirectory()||stat.isSymbolicLink())throw new Error('native_directory_invalid');
  const files=(await fs.readdir(directory)).filter(name=>/^connection-[a-f0-9-]{36}\.json$/.test(name)).map(name=>path.join(directory,name));
  // A native host that crashed leaves its advertisement behind; it would read as a failed probe forever.
  const live=[];
  for(const file of files){if(await abandonedAdvertisement(file))await fs.unlink(file).catch(()=>{});else live.push(file);}
  if(live.length>32)throw new Error('native_connection_capacity');
  return live;
}
async function abandonedAdvertisement(file:string):Promise<boolean>{
  let pid:unknown;
  try{const stat=await fs.lstat(file);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>4096)return false;pid=JSON.parse(await fs.readFile(file,'utf8'))?.pid;}catch{return false;}
  if(!Number.isSafeInteger(pid)||Number(pid)<=0)return false;
  try{process.kill(Number(pid),0);return false;}catch(error){return (error as NodeJS.ErrnoException).code==='ESRCH';}
}
/** What the helper Chrome starts for the add-on said as it failed just now. The add-on starts it again at least every 20
 * seconds, so a word older than a minute is of a trouble since gone. */
export async function helperFailure(directory:string):Promise<string|undefined>{
  try{
    const file=path.join(directory,HOST_FAILURE),stat=await fs.lstat(file);if(!stat.isFile()||stat.size>4096)return undefined;
    const {at,why}=JSON.parse(await fs.readFile(file,'utf8'));
    if(typeof at!=='number'||Math.abs(Date.now()-at)>60_000||typeof why!=='string'||!/^[A-Za-z_]{1,80}$/u.test(why))return undefined;
    return `Chrome is open and its tab add-on is on, but the helper program Chrome starts for it stops at once (${why}). Reloading the add-on does not help: tell the person this is a fault of Newton Browser. Chrome closed and opened again from the Dock may bring it back. A page that needs none of their sign-ins opens without it: browser.session.start with url alone.`;
  }catch{return undefined;}
}
export async function discoverExistingDirectory(directory:string):Promise<ExistingDiscovery>{
  const files=await nativeAdvertisements(directory);
  const found=await Promise.allSettled(files.map(file=>discoverExistingBrowser(file)));
  const connections=found.flatMap(result=>result.status==='fulfilled'?[result.value]:[]);
  const incomplete=found.some(result=>result.status==='rejected');
  // A browser whose connections are all in use is there but busy, not missing.
  const busy=found.some(result=>result.status==='rejected'&&(result.reason as Error)?.message==='native_connection_capacity');
  if(connections.length===1)return {...connections[0]!,incomplete:incomplete||connections[0]!.incomplete};
  const result:ExistingDiscovery={mode:'existing',available:connections.length>0,trust:'untrusted_page_content',tabs:[],connections,incomplete,...(!connections.length?{errorCode:busy?'native_connection_capacity':'adapter_unavailable'}:{})};
  const why=result.errorCode==='adapter_unavailable'?await helperFailure(directory):undefined;if(why)result.detail=why;
  while(true){
    try{encodeEngineResult(result,8192);break;}catch{
      result.incomplete=true;
      const largest=connections.reduce<ExistingDiscovery|undefined>((chosen,entry)=>!chosen||entry.tabs.length>chosen.tabs.length?entry:chosen,undefined);
      if(largest?.tabs.length){largest.tabs.pop();largest.incomplete=true;}else if(connections.length)connections.pop();else throw new Error('output_budget_exceeded');
    }
  }
  return result;
}
export async function discoverExistingBrowser(advertisement:string):Promise<ExistingDiscovery>{
  const client=await connectNative(advertisement);
  try{
    if(!['tab_claim','scoped_cdp','tab_inventory'].every(cap=>client.hello.capabilities.includes(cap)))throw new Error('native_protocol_mismatch');
    const inventory=await client.call('inventory',{},true);
    if(!Array.isArray(inventory.tabs))throw new Error('native_protocol_mismatch');
    const result:ExistingDiscovery={mode:'existing',available:true,trust:'untrusted_page_content',connectionId:existingConnectionId(advertisement),instanceId:client.hello.epoch,tabs:[],incomplete:inventory.incomplete===true||inventory.tabs.length>128};
    for(const tab of inventory.tabs.slice(0,128)){
      if(!tab||!Number.isSafeInteger(tab.tabId)||tab.tabId<=0||typeof tab.url!=='string'||typeof tab.title!=='string'||typeof tab.claimed!=='boolean'){result.incomplete=true;continue;}
      let url:URL;try{url=new URL(tab.url);}catch{continue;}
      if(!['http:','https:'].includes(url.protocol)||url.username||url.password)continue;
      const title=redactText(tab.title),location=redactText(url.href);
      result.tabs.push({tabId:tab.tabId,title:title.slice(0,256),url:location.slice(0,2048),claimed:tab.claimed});
      if(title.length>256||location.length>2048)result.incomplete=true;
      try{encodeEngineResult({...result,incomplete:true},8192);}catch{result.tabs.pop();result.incomplete=true;break;}
    }
    return result;
  }finally{client.close();}
}

/** A connection to one tab of the person's browser: the one named, or a new one. */
export async function connectExistingTab(advertisement:string,tabId:number|undefined,expectedInstanceId?:string):Promise<EngineConnection>{
  const client=await connectNative(advertisement,expectedInstanceId);
  const initial:Record<string,unknown>[]=[];
  const stopBuffer=client.onEvent(message=>{if(initial.length<64)initial.push(message);else client.close();});
  try{
    if(!client.hello.capabilities.includes('tab_claim')||!client.hello.capabilities.includes('scoped_cdp'))throw new Error('native_protocol_mismatch');
    if(tabId===undefined&&!client.hello.capabilities.includes('create_tab'))throw new Error('unsupported_capability');
    const token=tabId===undefined?await client.call('create_tab',{}):await client.call('claim',{tabId});
    if(token.epoch!==client.hello.epoch||!Number.isSafeInteger(token.generation)||Number(token.generation)<1||!Number.isSafeInteger(token.tabId)||Number(token.tabId)<1||(tabId!==undefined&&token.tabId!==tabId))throw new Error('native_protocol_mismatch');
    stopBuffer();
    return existingPageConnection(client,{tabId:Number(token.tabId),epoch:client.hello.epoch,generation:Number(token.generation)},initial);
  }catch(error){stopBuffer();client.close();throw error;}
}
