// @vitest-environment jsdom
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {act,cleanup,renderHook,waitFor} from '@testing-library/react';
import {prioritizedTranslationChunks,useTranslateLines} from '../src/use-translate-lines';
const api=vi.hoisted(()=>({fetch:vi.fn()}));
vi.mock('../src/translation-batch',()=>({translateExtensionBatch:api.fetch}));
const cues=Array.from({length:40},(_,i)=>({start:i,end:i+1,text:String(i)}));
beforeEach(()=>{api.fetch.mockReset();});afterEach(cleanup);
describe('bounded subtitle scheduler',()=>{
  it('stops speculative work when hidden and resumes current chunk when visible',async()=>{
    let finish!:(values:string[])=>void;api.fetch.mockImplementationOnce(()=>new Promise(r=>{finish=r;}));
    const {result}=renderHook(()=>useTranslateLines(cues,'en','es',12,true,0,'a'));
    await waitFor(()=>expect(api.fetch).toHaveBeenCalledTimes(1));
    const hidden=vi.spyOn(document,'hidden','get').mockReturnValue(true);
    act(()=>document.dispatchEvent(new Event('visibilitychange')));
    expect((api.fetch.mock.calls[0][5] as AbortSignal).aborted).toBe(true);
    await act(async()=>finish(['a','b','c','d','e']));
    expect(api.fetch).toHaveBeenCalledTimes(1);expect(result.current.translated.size).toBe(0);
    api.fetch.mockImplementation((_owner,texts)=>Promise.resolve(texts));
    hidden.mockReturnValue(false);
    act(()=>document.dispatchEvent(new Event('visibilitychange')));
    await waitFor(()=>expect(result.current.translated.get(12)).toBe('12'));
    hidden.mockRestore();
  });

  it('bounds preview and chooses directional adjacent batch',()=>{
    expect(prioritizedTranslationChunks(7,10,1)).toEqual([1]);
    expect(prioritizedTranslationChunks(40,10,1)).toEqual([]);
    expect(prioritizedTranslationChunks(12,40,-1)).toEqual([2,1]);
  });
  it('one in flight, seek drops obsolete queued adjacent batch, no identity rerender duplicate',async()=>{
    const finishes:Array<(v:string[])=>void>=[];
    api.fetch.mockImplementation(()=>new Promise(r=>finishes.push(r)));
    const {rerender,result}=renderHook(({index,track})=>useTranslateLines(track,'en','es',index,true,0,'a'),{initialProps:{index:12,track:cues}});
    await waitFor(()=>expect(api.fetch).toHaveBeenCalledTimes(1));
    expect(api.fetch.mock.calls[0][1]).toEqual(['10','11','12','13','14']);
    rerender({index:31,track:cues.map(c=>({...c}))});
    expect(api.fetch).toHaveBeenCalledTimes(1);
    await act(async()=>finishes[0](['A','B','C','D','E']));
    await waitFor(()=>expect(api.fetch).toHaveBeenCalledTimes(2));
    expect(api.fetch.mock.calls[1][1]).toEqual(['30','31','32','33','34']);
    await act(async()=>finishes[1](['A','B','C','D','E']));
    await waitFor(()=>expect(api.fetch).toHaveBeenCalledTimes(3));
    expect(api.fetch.mock.calls[2][1]).toEqual(['35','36','37','38','39']);
    await act(async()=>finishes[2](['A','B','C','D','E']));
    expect(result.current.translated.get(31)).toBe('B');
    expect(api.fetch).toHaveBeenCalledTimes(3);
  });
  it('fails once until explicit retry and invalidates changed middle cue despite same endpoints',async()=>{
    api.fetch.mockRejectedValueOnce(new Error('test')).mockImplementation((_o,texts)=>Promise.resolve(texts.map((t:string)=>'T'+t)));
    const {rerender,result}=renderHook(({index,track})=>useTranslateLines(track,'en','es',index,true,0,'a'),{initialProps:{index:12,track:cues}});
    await waitFor(()=>expect(result.current.error).toBeTruthy());
    rerender({index:13,track:cues});
    expect(api.fetch).toHaveBeenCalledTimes(1);
    act(()=>result.current.retry());await waitFor(()=>expect(result.current.translated.get(12)).toBe('T12'));
    const changed=cues.map((c,i)=>i===12?{...c,text:'changed'}:c);
    rerender({index:13,track:changed});
    await waitFor(()=>expect(result.current.translated.get(12)).toBe('Tchanged'));
  });
});
