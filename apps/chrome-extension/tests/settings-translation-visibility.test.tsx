// @vitest-environment jsdom
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {act,cleanup,renderHook,waitFor} from '@testing-library/react';
import {useSettingsPreviewTranslation} from '../src/use-settings-preview-translation';
const api=vi.hoisted(()=>({fetch:vi.fn(),owner:null as string|null}));
vi.mock('../src/translation-auth',()=>({useTranslationOwner:()=>api.owner}));
vi.mock('../src/translation-batch',()=>({translateExtensionBatch:api.fetch}));
beforeEach(()=>{api.owner='a';api.fetch.mockReset();vi.stubGlobal('chrome',{storage:{local:{get:vi.fn(async()=>({l1Language:'en'}))}}});});
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
describe('settings preview demand',()=>{
  it('does not translate hidden/non-Display settings or guest and discards late results',async()=>{
    let finish!:(values:string[])=>void;api.fetch.mockImplementationOnce(()=>new Promise(r=>{finish=r;}));
    const {result,rerender}=renderHook(({open,category})=>useSettingsPreviewTranslation(open,category,true,'hola','es',0),{initialProps:{open:false,category:'display'}});
    await act(async()=>{});expect(api.fetch).not.toHaveBeenCalled();
    rerender({open:true,category:'speech'});expect(api.fetch).not.toHaveBeenCalled();
    api.owner=null;rerender({open:true,category:'display'});expect(api.fetch).not.toHaveBeenCalled();
    api.owner='a';rerender({open:true,category:'display'});await waitFor(()=>expect(api.fetch).toHaveBeenCalledTimes(1));
    const signal=api.fetch.mock.calls[0][5] as AbortSignal;
    rerender({open:true,category:'playback'});expect(signal.aborted).toBe(true);
    await act(async()=>finish(['old']));expect(result.current).toBe('');
    api.fetch.mockResolvedValue(['new']);
    rerender({open:true,category:'display'});await waitFor(()=>expect(result.current).toBe('new'));
  });
});
