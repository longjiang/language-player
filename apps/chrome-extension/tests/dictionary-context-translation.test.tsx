// @vitest-environment jsdom
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {act,cleanup,renderHook,waitFor} from '@testing-library/react';
import {useDictionaryContextTranslation} from '../src/use-dictionary-context-translation';
const api=vi.hoisted(()=>({apiFetch:vi.fn(),owner:'a' as string|null}));
vi.mock('../src/translation-auth',()=>({useTranslationOwner:()=>api.owner,authenticatedTranslationFetch:(_:string,url:string,init:any)=>api.apiFetch(url,init)}));
let listeners=new Set<(changes:any,area:string)=>void>();
let settings:boolean|undefined=false;
function change(value:boolean){settings=value;act(()=>{for(const listener of listeners)listener({showTranslation:{newValue:value}},'local');});}
beforeEach(()=>{
  settings=false;api.owner='a';listeners=new Set();api.apiFetch.mockReset();
  vi.stubGlobal('chrome',{storage:{local:{get:vi.fn(async()=>({showTranslation:settings}))},onChanged:{addListener:(fn:any)=>listeners.add(fn),removeListener:(fn:any)=>listeners.delete(fn)}}});
});
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
describe('dictionary context follows translation Settings',()=>{
  it('guest does not dispatch and owner switch cannot show cached prior result',async()=>{
    settings=true;api.owner=null;
    api.apiFetch.mockResolvedValue({ok:true,json:async()=>({translated_texts:['Hello']})});
    const {result,rerender}=renderHook(()=>useDictionaryContextTranslation('Hola','en','es'));
    await act(async()=>{});expect(api.apiFetch).not.toHaveBeenCalled();
    api.owner='a';rerender();await waitFor(()=>expect(result.current.translation).toBe('Hello'));
    api.owner=null;rerender();expect(result.current.translation).toBeNull();
    api.owner='b';rerender();expect(result.current.translation).toBeNull();
    await waitFor(()=>expect(api.apiFetch).toHaveBeenCalledTimes(2));
  });
  it('does not translate while off; enables, hides and restores without duplicate calls',async()=>{
    api.apiFetch.mockResolvedValue({ok:true,json:async()=>({translated_texts:['Hello']})});
    const {result}=renderHook(()=>useDictionaryContextTranslation('Hola','en','es'));
    await act(async()=>{});
    expect(api.apiFetch).not.toHaveBeenCalled();expect(result.current.enabled).toBe(false);
    change(true);
    await waitFor(()=>expect(result.current.translation).toBe('Hello'));
    expect(api.apiFetch).toHaveBeenCalledTimes(1);
    change(false);
    expect(result.current.translation).toBeNull();expect(result.current.translating).toBe(false);
    change(true);
    expect(result.current.translation).toBe('Hello');expect(api.apiFetch).toHaveBeenCalledTimes(1);
  });
  it('waits for settings and ignores a result for a different sentence or disabled setting',async()=>{
    let resolve!: (r:any)=>void;
    settings=true;api.apiFetch.mockImplementationOnce(()=>new Promise(r=>{resolve=r;}));
    const {result,rerender}=renderHook(({text})=>useDictionaryContextTranslation(text,'en','es'),{initialProps:{text:'Hola'}});
    expect(api.apiFetch).not.toHaveBeenCalled();
    await waitFor(()=>expect(api.apiFetch).toHaveBeenCalledTimes(1));
    change(false);await act(async()=>resolve({ok:true,json:async()=>({translated_texts:['Hello']})}));
    expect(result.current.translation).toBeNull();
    rerender({text:'Adiós'});expect(api.apiFetch).toHaveBeenCalledTimes(1);expect(result.current.translation).toBeNull();
    api.apiFetch.mockResolvedValue({ok:true,json:async()=>({translated_texts:['Goodbye']})});
    change(true);await waitFor(()=>expect(result.current.translation).toBe('Goodbye'));
    expect(api.apiFetch).toHaveBeenCalledTimes(2);
  });
  it('same language never spends a translation request',async()=>{
    settings=true;
    const {result}=renderHook(()=>useDictionaryContextTranslation('Hola','es','es'));
    await act(async()=>{});
    expect(result.current.enabled).toBe(false);expect(api.apiFetch).not.toHaveBeenCalled();
  });
});
