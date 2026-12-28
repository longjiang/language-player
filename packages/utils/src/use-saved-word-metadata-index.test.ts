// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EMPTY_SAVED_WORD_FILTERS, SAVED_WORD_UNKNOWN_LEVEL, projectSavedWordFilterPage, type SavedWordFilterMetadata, type SavedWordFilters } from '@langplayer/shared';
import { useSavedWordMetadataIndex } from './use-saved-word-metadata-index';
import { type SavedWordMetadataMap, type SavedWordMetadataScope, type SavedWordMetadataStore } from './saved-word-metadata-index';
import type { SavedWordFilterCandidate } from './saved-word-filter-metadata';
afterEach(cleanup);
const roster=Array.from({length:4000},(_,i)=>({id:'entry-'+i,forms:['head-'+i],date:Date.now()}));
const candidate=(w:typeof roster[number])=>w;
const date=(w:typeof roster[number])=>w.date;
const seed=()=>undefined;
const determiner={...EMPTY_SAVED_WORD_FILTERS,pos:'determiner'};
function fixture(){
  const byScope=new Map<string,Record<string,SavedWordFilterMetadata>>();
  const scopeKey=(s:SavedWordMetadataScope)=>JSON.stringify(s);
  const store:SavedWordMetadataStore={
    read:vi.fn(async (s:SavedWordMetadataScope)=>byScope.get(scopeKey(s))??{}),
    write:vi.fn(async(s:SavedWordMetadataScope,values:Record<string,SavedWordFilterMetadata>,ids:readonly string[])=>{const set=new Set(ids);const merged={...byScope.get(scopeKey(s)),...values};
      byScope.set(scopeKey(s),Object.fromEntries(Object.entries(merged).filter(([id])=>set.has(id))));}),
    clear:vi.fn(async()=>{byScope.clear();}),
  };
  let inFlight=0,max=0;
  const resolveBatch=vi.fn(async(batch:readonly SavedWordFilterCandidate[]):Promise<SavedWordMetadataMap>=>{
    inFlight++;max=Math.max(max,inFlight);
    await new Promise(r=>setTimeout(r,2));
    inFlight--;
    return Object.fromEntries(batch.map(w=>[w.id,{part_of_speech:Number(w.id.slice(6))%50===0?'determiner':'noun',levels:null}]));
  });
  const loadVersion=vi.fn(async()=>({key:'v1',durable:true,batchSize:512,remoteVersion:'v1'}));
  return{store,resolveBatch,loadVersion,getMax:()=>max};
}
describe('SPEC-158 index',()=>{
  it('4,000 cold records: <=8 compact batches, max two in flight; warm reopen has no metadata batch',async()=>{
    const f=fixture();
    const props=(filters:SavedWordFilters)=>({roster,candidates:roster,owner:'account:fixture',l2:'es',search:'',filters,
      toCandidate:candidate,getDate:date,seed,...f});
    const start=performance.now();
    const {result,unmount}=renderHook(()=>useSavedWordMetadataIndex(props(determiner)));
    await waitFor(()=>expect(result.current.words).toHaveLength(48),{timeout:3000});
    expect(result.current.words[0]?.id).toBe('entry-0');
    expect(result.current.words.at(-1)?.id).toBe('entry-2350');
    act(()=>result.current.loadMore());
    await waitFor(()=>{expect(result.current.words).toHaveLength(80);expect(result.current.classified).toBe(4000);},{timeout:3000});
    expect(f.resolveBatch.mock.calls.length).toBe(8);
    expect(f.getMax()).toBe(2);
    const cold=performance.now()-start;
    unmount();
    f.resolveBatch.mockClear();
    const warmStart=performance.now();
    const warm=renderHook(()=>useSavedWordMetadataIndex(props(determiner)));
    await waitFor(()=>expect(warm.result.current.words).toHaveLength(48));
    expect(f.resolveBatch).not.toHaveBeenCalled();
    console.log('synthetic 4k coordinator cold+exhaust ms',Math.round(cold),'warm reopen ms',Math.round(performance.now()-warmStart));
  });
  it('50,000-row warm projection preserves exact page and zero-match exhaustion',()=>{
    const large=Array.from({length:50_000},(_,i)=>({id:i,date:Date.now()}));
    const metadata=large.map(w=>({part_of_speech:w.id%50===0?'det':'noun',levels:null}));
    const samples:number[]=[];
    for(let i=0;i<10;i++){
      const began=performance.now();
      const page=projectSavedWordFilterPage(large,determiner,'es',w=>metadata[w.id],w=>w.date,48,512);
      const empty=projectSavedWordFilterPage(large,{...EMPTY_SAVED_WORD_FILTERS,pos:'particle'},'es',w=>metadata[w.id],w=>w.date,48,512);
      expect(page.words.map(w=>w.id)).toEqual(Array.from({length:48},(_,j)=>j*50));
      expect(empty.words).toHaveLength(0);expect(empty.pending).toHaveLength(0);expect(empty.hasMore).toBe(false);
      samples.push(performance.now()-began);
    }
    samples.sort((a,b)=>a-b);
    console.log('50k warm first-page + exhaustion p95 ms',samples[9]!.toFixed(2));
  });
  it('initial auth hydration preserves durable cache and avoids all metadata batches',async()=>{
    const f=fixture(),small=roster.slice(0,2);
    await f.store.write({owner:'account:fixture',l2:'es',version:'v1'},
      {[small[0]!.id]:{part_of_speech:'det'},[small[1]!.id]:{part_of_speech:'noun'}},small.map(w=>w.id));
    const {result,rerender}=renderHook(({owner}:{owner:string|null})=>useSavedWordMetadataIndex({roster:small,candidates:small,owner,l2:'es',search:'',filters:determiner,
      toCandidate:candidate,getDate:date,seed,...f}),{initialProps:{owner:null as string|null}});
    rerender({owner:'account:fixture'});
    await waitFor(()=>expect(result.current.words.map(w=>w.id)).toEqual([small[0]!.id]));
    expect(f.store.clear).not.toHaveBeenCalled();
    expect(f.resolveBatch).not.toHaveBeenCalled();
  });
  it('version changes cannot reuse previous cached levels' ,async()=>{
    const f=fixture(),small=roster.slice(0,2);
    const local=(version:string)=>async()=>({key:version,durable:true,batchSize:512,remoteVersion:version});
    const load1=local('v1'),load2=local('v2');
    const v1=renderHook(()=>useSavedWordMetadataIndex({roster:small,candidates:small,owner:'anonymous',l2:'es',search:'',filters:determiner,
      toCandidate:candidate,getDate:date,seed,...f,loadVersion:load1}));
    await waitFor(()=>expect(v1.result.current.words).toHaveLength(1));
    v1.unmount();f.resolveBatch.mockClear();
    const v2=renderHook(()=>useSavedWordMetadataIndex({roster:small,candidates:small,owner:'anonymous',l2:'es',search:'',filters:determiner,
      toCandidate:candidate,getDate:date,seed,...f,loadVersion:load2}));
    await waitFor(()=>expect(v2.result.current.words).toHaveLength(1));
    expect(f.resolveBatch).toHaveBeenCalledTimes(1);
  });
  it('never treats unavailable level metadata as Unknown; verified POS still filters',async()=>{
    const f=fixture(), small=roster.slice(0,3);
    const resolveBatch=vi.fn(async()=>({
      [small[0]!.id]:{part_of_speech:'determiner',levelAvailable:false,levels:null},
      [small[1]!.id]:{part_of_speech:'determiner',levels:[]},
      [small[2]!.id]:null,
    }));
    const {result,rerender}=renderHook(({filters})=>useSavedWordMetadataIndex({roster:small,candidates:small,owner:'anonymous',l2:'es',search:'',filters,
      toCandidate:candidate,getDate:date,seed,...f,resolveBatch}),{initialProps:{filters:determiner}});
    await waitFor(()=>expect(result.current.words).toHaveLength(2));
    rerender({filters:{...EMPTY_SAVED_WORD_FILTERS,level:SAVED_WORD_UNKNOWN_LEVEL}});
    await waitFor(()=>expect(result.current.words.map(w=>w.id)).toEqual([small[1]!.id]));
    expect(result.current.unavailableCount).toBe(2);
  });
  it('drops stale account-scoped requests and does not leak their late result',async()=>{
    const f=fixture(),small=roster.slice(0,2);
    const pending:{signal:AbortSignal;finish:(v:SavedWordMetadataMap)=>void}[]=[];
    const resolveBatch=vi.fn((_batch:readonly SavedWordFilterCandidate[],_version:unknown,signal:AbortSignal)=>
      new Promise<SavedWordMetadataMap>(finish=>pending.push({signal,finish})));
    const {result,rerender}=renderHook(({owner})=>useSavedWordMetadataIndex({roster:small,candidates:small,owner,l2:'es',search:'',filters:determiner,
      toCandidate:candidate,getDate:date,seed,...f,resolveBatch}),{initialProps:{owner:'account:a'}});
    await waitFor(()=>expect(pending).toHaveLength(1));
    rerender({owner:'account:b'});
    await waitFor(()=>expect(pending).toHaveLength(2));
    expect(pending[0]!.signal.aborted).toBe(true);
    await act(async()=>pending[0]!.finish(Object.fromEntries(small.map(w=>[w.id,{part_of_speech:'determiner'}]))));
    expect(result.current.words).toHaveLength(0);
    await act(async()=>pending[1]!.finish(Object.fromEntries(small.map(w=>[w.id,null]))));
    expect(result.current.words).toHaveLength(0);
    expect(result.current.unavailableCount).toBe(2);
  });
});
