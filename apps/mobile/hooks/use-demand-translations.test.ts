// @vitest-environment jsdom
import {act,renderHook,waitFor} from '@testing-library/react';
import {beforeEach,expect,it,vi} from 'vitest';
import {useDemandTranslations} from './use-demand-translations';
const state=vi.hoisted(()=>({owner:'A' as string|null,focus:true,setting:true,fetcher:vi.fn()}));
vi.mock('@/hooks/use-translation-access',()=>({useTranslationAccess:()=>({ownerId:state.owner,fetcher:state.fetcher})}));
vi.mock('@/hooks/use-translation-demand-active',()=>({useTranslationDemandActive:()=>state.focus}));
vi.mock('@/contexts/SettingsContext',()=>({useSettingsContext:()=>({loaded:true,getL2:()=>({display:{translation:state.setting}})})}));
vi.mock('@/lib/api-url',()=>({PYTHON_API_URL:'fixture'}));
vi.mock('@/lib/logger',()=>({logwarn:vi.fn()}));
const texts=['one','two','three','offscreen'],keys=['a','b','c','d'],forms=[null,null,null,null];
beforeEach(()=>{state.owner='A';state.focus=true;state.setting=true;state.fetcher.mockReset();state.fetcher.mockImplementation(async(_:string,init:RequestInit)=>{
 const body=JSON.parse(String(init.body));return Response.json({translated_texts:body.texts.map((s:string)=>s+' translated')});
});});
it('translates demanded rows only, reuses overlap, and never starts on guest/unfocused/disabled surface',async()=>{
 const {result,rerender}=renderHook(({visible,enabled})=>useDemandTranslations(texts,'en','es',forms,keys,visible,'corpus',enabled),{initialProps:{visible:['a','b'],enabled:true}});
 await waitFor(()=>expect(result.current.translations[0]).toBe('one translated'));
 expect(JSON.parse(state.fetcher.mock.calls[0]![1].body).texts).toEqual(['one','two']);
 rerender({visible:['b','c'],enabled:true});
 await waitFor(()=>expect(result.current.translations[2]).toBe('three translated'));
 expect(JSON.parse(state.fetcher.mock.calls[1]![1].body).texts).toEqual(['three']);
 rerender({visible:['d'],enabled:false});
 expect(state.fetcher).toHaveBeenCalledTimes(2);
 state.focus=false;rerender({visible:['d'],enabled:true});expect(state.fetcher).toHaveBeenCalledTimes(2);
 state.focus=true;state.owner=null;rerender({visible:['d'],enabled:true});expect(state.fetcher).toHaveBeenCalledTimes(2);
 state.owner='B';rerender({visible:['b'],enabled:true});
 await waitFor(()=>expect(state.fetcher).toHaveBeenCalledTimes(3));
 expect(JSON.parse(state.fetcher.mock.calls[2]![1].body).texts).toEqual(['two']);
});
it('discards late hidden row responses and can request the row when displayed again',async()=>{
 let finish!:(r:Response)=>void;
 state.fetcher.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
 const {result,rerender}=renderHook((enabled:boolean)=>useDemandTranslations(texts,'en','es',forms,keys,['a'],'corpus',enabled),{initialProps:true});
 await waitFor(()=>expect(state.fetcher).toHaveBeenCalledTimes(1));
 rerender(false);
 expect(state.fetcher.mock.calls[0]![1].signal.aborted).toBe(true);
 await act(async()=>finish(Response.json({translated_texts:['stale']})));
 expect(result.current.translations).toEqual([]);
 rerender(true);
 await waitFor(()=>expect(result.current.translations[0]).toBe('one translated'));
});
