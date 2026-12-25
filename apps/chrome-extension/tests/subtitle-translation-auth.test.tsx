// @vitest-environment jsdom
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {act,cleanup,renderHook,waitFor} from '@testing-library/react';
import {useTranslateLines} from '../src/use-translate-lines';
const api=vi.hoisted(()=>({fetch:vi.fn()}));
vi.mock('../src/translation-auth',()=>({authenticatedTranslationFetch:api.fetch}));
vi.mock('../src/i18n',()=>({logwarn:()=>{}}));
const cues=[{start:0,end:1,text:'Hola'}];
beforeEach(()=>{api.fetch.mockReset();vi.stubGlobal('chrome',{runtime:{getManifest:()=>({version:'1.0.1.1'})}});});
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
describe('subtitle translation authentication',()=>{
  it('never starts while signed out; hides and ignores late prior-owner translations',async()=>{
    let finish!:(value:any)=>void;
    api.fetch.mockImplementationOnce(()=>new Promise(r=>{finish=r;}));
    const {result,rerender}=renderHook(({owner}:{owner:string|null})=>useTranslateLines(cues,'en','es',0,true,0,owner),{initialProps:{owner:null as string|null}});
    await act(async()=>{});expect(api.fetch).not.toHaveBeenCalled();
    rerender({owner:'a'});
    await waitFor(()=>expect(api.fetch).toHaveBeenCalledTimes(1));
    rerender({owner:null});expect(result.current.translated.size).toBe(0);
    await act(async()=>finish({ok:true,json:async()=>({translated_texts:['old']})}));
    expect(result.current.translated.size).toBe(0);
    api.fetch.mockResolvedValue({ok:true,json:async()=>({translated_texts:['new']})});
    rerender({owner:'b'});
    await waitFor(()=>expect(result.current.translated.get(0)).toBe('new'));
    expect(api.fetch).toHaveBeenCalledTimes(2);
  });
});
