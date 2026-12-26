import test from 'node:test';
import assert from 'node:assert/strict';
import {EngineError} from '@newton-browser/core';
import {PageExecutor} from '../src/page-executor.ts';
import {CommandContext} from '../src/command-context.ts';
import {SessionEngine} from '../src/session-engine.ts';

function fixture(){
  const executor=new PageExecutor({epoch:'epoch',claimGeneration:1,rootTargetId:'page',signal:new AbortController().signal,wire:{send:async()=>({}),onEvent:()=>()=>{}}});
  executor.directory.addPage('page');executor.directory.registerRoute('route');
  executor.directory.navigate('page',{frameId:'frame',route:'route',loaderId:'first'});
  return {executor,page:executor.bindPage(),context:new CommandContext(1000)};
}

test('action feedback refreshes once when navigation commits during the optional read',async()=>{
  const {executor,page,context}=fixture();let reads=0;
  executor.observeLocalFeedback=async()=>{
    reads++;executor.directory.navigate('page',{frameId:'frame',route:'route',loaderId:'second'});
    throw new EngineError('stale_target');
  };
  executor.observe=async(_context,current,budget)=>{
    reads++;assert.equal(_context,context);assert.equal(budget.maxBytes,8192);
    return {state:'available',trust:'untrusted_page_content',scope:'page',page:current,nodes:[]};
  };
  try{
    const result=await executor.observeAfterAction(context,page,8192);
    assert.equal(result.page.pageId,page.pageId);assert.ok(result.page.documentGeneration>page.documentGeneration);
    assert.equal(reads,2);
  }finally{context.dispose();}
});

test('feedback never retries unchanged documents, unrelated errors or repeated navigation',async()=>{
  for(const scenario of ['unchanged','unrelated','repeated','replaced field']){
    const {executor,page,context}=fixture();let reads=0;
    // A field the page swapped in place is worth one read of the page; nothing else in an unchanged document is.
    if(scenario==='replaced field')executor.localField=executor.directory.binding(page,1);
    executor.observeLocalFeedback=async()=>{
      reads++;
      if(scenario!=='unchanged'&&scenario!=='replaced field')executor.directory.navigate('page',{frameId:'frame',route:'route',loaderId:'second'});
      throw new EngineError(scenario==='unrelated'?'evidence_unavailable':'stale_target');
    };
    executor.observe=async()=>{reads++;throw new EngineError('stale_target');};
    try{
      await assert.rejects(executor.observeAfterAction(context,page,8192),{code:scenario==='unrelated'?'evidence_unavailable':'stale_target'});
      assert.equal(reads,scenario==='repeated'||scenario==='replaced field'?2:1);
    }finally{context.dispose();}
  }
});

test('a read the page did not answer because it began to leave says which document is coming, after an action too',async()=>{
  for(const leaves of [true,false]){
    const {executor,page,context}=fixture();context.dispose();
    const stalls=context=>{if(leaves)executor.pendingNavigations.set(page.pageId,'https://shop.example/results');return context.read(()=>new Promise(()=>{}));};
    executor.act=async()=>({state:'not_requested'});executor.arrive=async(_context,current)=>({page:current,coming:false});executor.front=async()=>undefined;
    executor.observeLocalFeedback=stalls;executor.observe=stalls;
    const engine=new SessionEngine('leaves',executor);
    const acted=await engine.submit({commandId:1,action:{kind:'press',keys:['Enter']},timeoutMs:300,maxBytes:8192,observe:'local'});
    executor.pendingNavigations.clear();
    const read=await engine.observe({timeoutMs:300});
    for(const seen of [acted.observation,read]){
      if(leaves)assert.deepEqual([seen.state,seen.navigation],['incomplete',{state:'pending',url:'https://shop.example/results'}],JSON.stringify(seen));
      else assert.deepEqual([seen.state,seen.errorCode],['unavailable','timed_out'],JSON.stringify(seen));
    }
    assert.equal(acted.reason,'completed',JSON.stringify(acted));
  }
});
