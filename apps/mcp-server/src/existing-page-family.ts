import {EngineError,detachedDetail} from '@newton-browser/core';
import type {NativeClient} from './native-client.ts';
import type {EngineConnection,EngineWire} from '@newton-browser/driver/connection';

type Token={tabId:number;epoch:string;generation:number};
type Value=Record<string,unknown>;
type Event=Parameters<Parameters<EngineWire['onEvent']>[0]>[0];
function token(value:unknown,epoch:string):Token|undefined{
  if(!value||typeof value!=='object')return;
  const candidate=value as Token;
  if(candidate.epoch===epoch&&Number.isSafeInteger(candidate.tabId)&&candidate.tabId>0&&Number.isSafeInteger(candidate.generation)&&candidate.generation>0)return {tabId:candidate.tabId,epoch,generation:candidate.generation};
}
/** Chrome answers these once the page took them: a busy page or a slow site has as long as the command they belong to. */
const PAGE_ANSWER_MS=125_000;
const waitsForPage=(method:string)=>method.startsWith('Input.')||['Page.navigate','Page.reload','Page.navigateToHistoryEntry','DOM.focus','DOM.scrollIntoViewIfNeeded','DOM.setFileInputFiles'].includes(method);
const frameLeft=()=>new EngineError('stale_target',undefined,'The frame left before it answered; look again before repeating an action.');
/** One native owner, multiple explicitly owned debugger claims. Only the trusted
 * adapter's opener-attributed events can add a page; arbitrary target IDs cannot. */
export function existingPageConnection(client:NativeClient,root:Token,initial:Value[]=[]):EngineConnection{
  const claims=new Map<number,Token>([[root.tabId,root]]),routes=new Map<string,number>(),routeEnds=new Map<string,AbortController>(),detachedReasons=new Map<number,string>();
  // Tabs Chrome detached the debugger from while they stayed open: closing the session still closes the ones it opened.
  const detachedClaims=new Map<number,Token>();
  const listeners=new Set<(event:Event)=>void|Promise<void>>(),queued:Event[]=[];
  let closed=false,keepShown=false;
  const emit=(event:Event)=>{
    if(listeners.size){for(const listener of listeners)void listener(event);}
    else if(queued.length<64)queued.push(event);else client.close();
  };
  const receive=(message:Value)=>{
    if(closed)return;
    const received=token(message.token,root.epoch),owned=received&&claims.get(received.tabId);
    if(!received||!owned||owned.generation!==received.generation)return;
    const event=message.event as Event|undefined;
    if(!event||typeof event.method!=='string'||!event.params||typeof event.params!=='object')return;
    if(event.method==='Newton.pageCreated'){
      const child=token(event.params.token,root.epoch);if(!child||claims.has(child.tabId))return;
      if(claims.size>=32){client.close();return;}
      claims.set(child.tabId,child);
      emit({method:'Target.targetCreated',params:{targetInfo:{type:'page',targetId:`tab_${child.tabId}`,openerId:`tab_${owned.tabId}`}},sessionId:null});return;
    }
    if(event.method==='Newton.pageClosed'){
      const reason=typeof event.params.reason==='string'&&/^[a-z_]{1,40}$/.test(event.params.reason)?event.params.reason:undefined;
      if(reason){detachedReasons.set(owned.tabId,reason);if(detachedClaims.size<32)detachedClaims.set(owned.tabId,owned);}
      claims.delete(owned.tabId);for(const [route,id] of routes)if(id===owned.tabId)routes.delete(route);
      // The reason goes with the page's end, so an act on it says Chrome detached it rather than an unknown page.
      emit({method:'Target.targetDestroyed',params:{targetId:`tab_${owned.tabId}`,...(reason?{reason}:{})},sessionId:null});return;
    }
    if(event.method==='Target.attachedToTarget'&&typeof event.params.sessionId==='string'){
      const route=event.params.sessionId;
      if((routes.has(route)&&routes.get(route)!==owned.tabId)||(!routes.has(route)&&routes.size>=256)){client.close();return;}
      routes.set(route,owned.tabId);
      if(!routeEnds.has(route)){routeEnds.set(route,new AbortController());if(routeEnds.size>1024)for(const old of routeEnds.keys())if(!routes.has(old)){routeEnds.delete(old);break;}}
    }
    if(event.method==='Target.detachedFromTarget'&&typeof event.params.sessionId==='string'&&routes.get(event.params.sessionId)===owned.tabId){
      // Chrome never answers a request to a frame that left. Waiting for one ran into the call's own limit, which closes the connection.
      routes.delete(event.params.sessionId);routeEnds.get(event.params.sessionId)?.abort(frameLeft());
    }
    emit(event);
  };
  const unsubscribe=client.onEvent(receive);for(const event of initial)receive(event);
  const resolve=(sessionId?:string|null):Token=>{
    const match=/^tab_([1-9][0-9]*)$/.exec(sessionId??`tab_${root.tabId}`);
    const tabId=match?Number(match[1]):routes.get(sessionId!);
    const owned=tabId===undefined?undefined:claims.get(tabId);
    if(!owned){
      // Chrome ended the debugger session on this tab; say so instead of a bare foreign target.
      const reason=tabId===undefined?undefined:detachedReasons.get(tabId);
      if(reason)throw new EngineError('connection_lost',undefined,detachedDetail(reason));
      throw new Error('foreign_target');
    }
    return owned;
  };
  return {rootTargetId:`tab_${root.tabId}`,epoch:root.epoch,claimGeneration:root.generation,signal:client.signal,borrowedTab:true,
    tracksOwnedPages:client.hello.capabilities.includes('owned_popups'),resumesTargets:client.hello.capabilities.includes('resume_targets'),opensLinks:client.hello.capabilities.includes('open_link'),
    wire:{
      async send(method,params={},sessionId){
        if(closed)throw new Error('connection_lost');
        if(method==='Target.attachToTarget'){
          if(typeof params.targetId!=='string'||!/^tab_[1-9][0-9]*$/.test(params.targetId))throw new Error('foreign_target');
          const owned=resolve(params.targetId);return {sessionId:`tab_${owned.tabId}`};
        }
        if(method==='Target.closeTarget'){
          const owned=resolve(typeof params.targetId==='string'?params.targetId:undefined);
          await client.call('release',{token:owned,close:true});
          receive({token:owned,event:{method:'Newton.pageClosed',params:{},sessionId:null}});
          return {};
        }
        if(method==='Newton.openLink'){await client.call('open_link',{token:resolve(sessionId),url:params.url});return {};}
        const end=sessionId?routeEnds.get(sessionId)?.signal:undefined;
        if(end?.aborted)throw end.reason;
        const owned=resolve(sessionId),rootRoute=`tab_${owned.tabId}`;
        const readOnly=method.startsWith('Accessibility.')||method.startsWith('Runtime.')||method.startsWith('DOM.get')||method.startsWith('DOM.query')||['DOM.describeNode','DOM.resolveNode','DOM.pushNodesByBackendIdsToFrontend'].includes(method)||method.startsWith('Page.get')||method==='Page.captureScreenshot';
        return client.call('command',{token:owned,method,params,...(sessionId&&sessionId!==rootRoute?{sessionId}:{})},readOnly,end,waitsForPage(method)?PAGE_ANSWER_MS:undefined);
      },
      onEvent(listener){
        if(listeners.size>=16)throw new Error('native_listener_capacity');listeners.add(listener);
        for(const event of queued.splice(0))void listener(event);
        return()=>{listeners.delete(listener);};
      },
    },
    leaveShownTabs(){keepShown=true;},
    drop(){client.close();},
    async close(){
      if(closed)return;closed=true;unsubscribe();listeners.clear();queued.length=0;
      try{
        if(client.signal.aborted)return;
        // An adapter before 0.7.36 refuses these, and the tab may have closed since: neither fails the stop.
        const detached=Promise.allSettled([...detachedClaims.values()].map(token=>client.call('release',{token,close:true,...(keepShown?{keepShown}:{})})));
        const results=await Promise.allSettled([...claims.values()].map(token=>client.call('release',{token,close:true,...(keepShown?{keepShown}:{})})));
        await detached;
        const failed=results.find(result=>result.status==='rejected');if(failed?.status==='rejected')throw failed.reason;
      }finally{claims.clear();detachedClaims.clear();routes.clear();client.close();}
    },
  };
}
