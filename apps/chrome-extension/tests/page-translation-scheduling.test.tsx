// @vitest-environment jsdom
import React from 'react';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {act,cleanup,render,waitFor} from '@testing-library/react';
import {PageTranslationPanel} from '../src/components/PageTranslationPanel';
const api=vi.hoisted(()=>({fetch:vi.fn()}));
vi.mock('../src/translation-auth',()=>({useTranslationOwner:()=> 'a'}));
vi.mock('../src/translation-batch',()=>({translateExtensionBatch:api.fetch}));
vi.mock('../src/i18n',()=>({t:(s:string)=>s,log:()=>{},logwarn:()=>{}}));
const blocks=Array.from({length:8},(_,i)=>({id:String(i),text:'text '+i}));
let listener:(entries:any[])=>void=()=>{};
class ObserverMock{
  constructor(cb:(entries:any[])=>void){listener=cb;}
  observe(){} disconnect(){}
}
function intersect(container:HTMLElement,ids:number[],visible=true){
  act(()=>listener(ids.map(id=>({target:container.querySelector('[data-block-id="'+id+'"]'),isIntersecting:visible}))));
}
beforeEach(()=>{
  api.fetch.mockReset();
  vi.stubGlobal('IntersectionObserver',ObserverMock);
  vi.stubGlobal('chrome',{tabs:{sendMessage:vi.fn(async()=>({ok:true,blocks}))},runtime:{onMessage:{addListener:()=>{},removeListener:()=>{}}}});
});
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
describe('extension page demand scheduler',()=>{
  it('queues visible only, one flight; drops rows that leave while waiting',async()=>{
    const finishes:Array<(v:string[])=>void>=[];
    api.fetch.mockImplementation(()=>new Promise(r=>finishes.push(r)));
    const {container}=render(<PageTranslationPanel tabId={1} l1Code="en" l2Code="es"/>);
    await waitFor(()=>expect(container.querySelectorAll('[data-block-id]')).toHaveLength(8));
    expect(api.fetch).not.toHaveBeenCalled();
    intersect(container,[0,1,2,3,4,5,6,7]);
    await waitFor(()=>expect(api.fetch).toHaveBeenCalledTimes(1));
    expect(api.fetch.mock.calls[0][1]).toEqual(blocks.slice(0,5).map(b=>b.text));
    intersect(container,[5,6],false);
    await act(async()=>finishes[0](['a','b','c','d','e']));
    await waitFor(()=>expect(api.fetch).toHaveBeenCalledTimes(2));
    expect(api.fetch.mock.calls[1][1]).toEqual(['text 7']);
    await act(async()=>finishes[1](['h']));
  });
  it('failed visible row does not auto retry on scroll',async()=>{
    api.fetch.mockRejectedValueOnce(new Error('test')).mockResolvedValue(['ok']);
    const {container}=render(<PageTranslationPanel tabId={1} l1Code="en" l2Code="es"/>);
    await waitFor(()=>expect(container.querySelectorAll('[data-block-id]')).toHaveLength(8));
    intersect(container,[0]);await waitFor(()=>expect(container.querySelector('.lpv-page-translation-retry')).toBeTruthy());
    intersect(container,[0],false);intersect(container,[0]);
    await act(async()=>{await new Promise(r=>setTimeout(r,80));});expect(api.fetch).toHaveBeenCalledTimes(1);
    act(()=>{(container.querySelector('.lpv-page-translation-retry') as HTMLElement).click();});
    await waitFor(()=>expect(api.fetch).toHaveBeenCalledTimes(2));
  });
});
