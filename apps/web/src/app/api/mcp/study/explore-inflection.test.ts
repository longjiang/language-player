import { describe, expect, it, vi } from 'vitest';
import { deriveReviewExampleTerms, inflect, type ExplorationTransport } from '../../../../../../mcp/src/explore';

describe('MCP ordinary dictionary inflection parity', () => {
  it('does not invoke Pattern for a known noun, as the normal UI does', async () => {
    const examples=vi.fn();
    const api={examples,analyze:vi.fn()} as unknown as ExplorationTransport;
    expect(await inflect(api,'es','cuarto','noun')).toBeNull();
    expect(examples).not.toHaveBeenCalled();
  });
  it('uses canonical Japanese language and the entry verb type', async () => {
    const examples=vi.fn(async(_path:string)=>[{table:'plain',field:'past',form:'食べた'}]);
    const api={examples,analyze:vi.fn()} as unknown as ExplorationTransport;
    expect(await inflect(api,'ja','食べる','v1,vt')).toEqual([{table:'plain',field:'past',form:'食べた'}]);
    const path=examples.mock.calls[0]?.[0] as unknown as string;
    expect(path).toBe('/inflect-japanese?text=%E9%A3%9F%E3%81%B9%E3%82%8B&lang=ja&verb_type=v1%2Cvt');
  });
  it('uses shared base-language request and preserves the complete real table',async()=>{
    const records=Array.from({length:160},(_,i)=>({table:'fixture',field:String(i),form:'form'+i}));
    const examples=vi.fn(async(_path:string)=>[...records,{table:'error',field:'',form:'Unsupported language'}]);
    const api={examples,analyze:vi.fn()} as unknown as ExplorationTransport;
    expect(await inflect(api,'es-ES','hacer','verb')).toEqual(records);
    expect(examples).toHaveBeenCalledWith('/inflect-pattern?text=hacer&lang=es');
  });
});

it('uses the normal optimized all-forms query and preserves the exact saved occurrence',async()=>{
  const examples=vi.fn(async(_path:string)=>[{table:'plain',field:'present',form:'voy'},'fui',{table:'error',form:'Unsupported language'}]);
  const api={examples,analyze:vi.fn()} as unknown as ExplorationTransport;
  const result=await deriveReviewExampleTerms(api,'es','fue',['fuimos'],true,{head:'ir',part_of_speech:'verb'});
  expect(result).toEqual({queryTerms:'ir,voy,fui,fue,fuimos',formSource:'dictionary_forms'});
  expect(examples).toHaveBeenCalledWith('/inflect-pattern?text=ir&lang=es');
  expect(await deriveReviewExampleTerms(api,'es','fue',['fuimos'],false,{head:'ir'})).toEqual({queryTerms:'fue',formSource:'saved_occurrence'});
});

it('keeps normal script forms and rejects a fabricated noun paradigm',async()=>{
  const examples=vi.fn();
  const api={examples,analyze:vi.fn()} as unknown as ExplorationTransport;
  const result=await deriveReviewExampleTerms(api,'zh','漢字',['汉字'],true,{head:'漢字',alternate:'汉字',pronunciation:'hànzì'});
  expect(result.queryTerms).toBe('漢字,汉字');
  expect(examples).not.toHaveBeenCalled();
  expect((await deriveReviewExampleTerms(api,'es','cuarto',[],true,{head:'cuarto',part_of_speech:'noun'})).queryTerms).toBe('cuarto');
  expect(examples).not.toHaveBeenCalled();
});

it('does not call a dictionary, inflection or video provider for an explicit empty normal advanced filter',async()=>{
  const {handleStudy}=await import('../../../../../../mcp/src/study-server');
  const calls:string[]=[];
  vi.stubGlobal('fetch',vi.fn(async(endpoint:string,init:RequestInit)=>{
    calls.push(endpoint);
    if(endpoint.endsWith('/mcp/study/read')){
      const body=JSON.parse(String(init.body));
      if(body.kind==='status')return Response.json({mode:'agent-only',writable:true,scopes:['review.read','review.write']});
      return Response.json({l1:'en',l2:'es',wordId:'w123',target:'voy',entry:{},forms:[],context:{text:'Voy.'},videoPolicy:{isPro:true,expand:false}});
    }
    throw Error('unexpected provider request');
  }));
  try{
    const url='https://study.example/api/mcp/study';
    const response=await handleStudy(new Request(url,{method:'POST',headers:{Authorization:'Bearer '+'T'.repeat(43),'Content-Type':'application/json',Accept:'application/json, text/event-stream'},
      body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'review_video_examples',arguments:{position:0,revision:'a'.repeat(64),categories:[]}}})}),'https://api.example',url);
    const result=(await response.json()).result;
    expect(result.structuredContent).toMatchObject({resultCount:0,results:[]});
    expect(calls.every(path=>path.endsWith('/mcp/study/read'))).toBe(true);
  }finally{vi.unstubAllGlobals();}
});
