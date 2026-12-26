// @vitest-environment jsdom
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach,beforeEach,expect,it,vi } from 'vitest';
import { useLazyTranslations } from './use-lazy-translations';

const state=vi.hoisted(()=>({owner:'owner' as string|null,fetch:vi.fn()}));
vi.mock('@/hooks/use-translation-owner',()=>({useTranslationOwner:()=>state.owner}));
vi.mock('@/lib/authenticated-fetch',()=>({authenticatedTranslationFetch:state.fetch}));
let notify:(indexes:number[],old?:number[])=>void;
const texts=Array.from({length:50},(_,i)=>`line ${i}`);
function Test(){
 const {containerRef,translations}=useLazyTranslations({texts,l1:'en',l2:'es'});
 return <div ref={containerRef}>{texts.map((text,i)=><p key={i} data-translation-index={i}>{translations[i]??text}</p>)}</div>;
}
beforeEach(()=>{
 state.owner='owner';state.fetch.mockReset();
 state.fetch.mockImplementation(async(_owner,url,init)=>Response.json({translated_texts:JSON.parse(init.body).texts.map((x:string)=>'translated '+x)}));
 Object.defineProperty(document,'visibilityState',{configurable:true,value:'visible'});
 vi.stubGlobal('IntersectionObserver',class{
   constructor(cb:(entries:unknown[])=>void){notify=(indexes,old=[])=>cb([...indexes.map(i=>({target:document.querySelector(`[data-translation-index="${i}"]`),isIntersecting:true})),...old.map(i=>({target:document.querySelector(`[data-translation-index="${i}"]`),isIntersecting:false}))]);}
   observe(){} disconnect(){}
 });
});
afterEach(()=>{cleanup();vi.unstubAllGlobals();});

it('only translates observed corpus rows, then newly observed rows, not full hidden list',async()=>{
 const view=render(<Test/>);
 expect(state.fetch).not.toHaveBeenCalled();
 act(()=>notify([2,3]));
 await waitFor(()=>expect(view.getByText('translated line 2')).toBeTruthy());
 expect(state.fetch).toHaveBeenCalledTimes(1);
 expect(JSON.parse(state.fetch.mock.calls[0]![2].body).texts).toEqual(['line 2','line 3']);
 act(()=>notify([3,12,13],[2]));
 await waitFor(()=>expect(view.getByText('translated line 12')).toBeTruthy());
 expect(state.fetch).toHaveBeenCalledTimes(2);
 expect(JSON.parse(state.fetch.mock.calls[1]![2].body).texts).toEqual(['line 12','line 13']);
});
it('guest never dispatches or renders generated corpus translation',async()=>{
 state.owner=null;render(<Test/>);
 await act(async()=>{await Promise.resolve();});
 expect(state.fetch).not.toHaveBeenCalled();
});
it('does not dispatch offscreen work after a failed visible batch',async()=>{
 state.fetch.mockResolvedValueOnce(new Response(null,{status:503}));
 render(<Test/>);act(()=>notify([2,3]));
 await waitFor(()=>expect(state.fetch).toHaveBeenCalledTimes(1));
 await act(async()=>{await Promise.resolve();});
 act(()=>notify([12,13],[2,3]));
 await act(async()=>{await Promise.resolve();});
 expect(state.fetch).toHaveBeenCalledTimes(1);
});
