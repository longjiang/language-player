import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {clearExtensionTranslationCache,translateExtensionBatch} from '../src/translation-batch';
const auth=vi.hoisted(()=>({getAuthState:vi.fn(),fetch:vi.fn(),listeners:[] as any[]}));
vi.mock('../src/auth',()=>({getAuthState:auth.getAuthState}));
vi.mock('../src/translation-auth',()=>({authenticatedTranslationFetch:auth.fetch}));
const response=(values:string[])=>({ok:true,json:async()=>({translated_texts:values})});
beforeEach(()=>{
  clearExtensionTranslationCache();auth.fetch.mockReset();auth.getAuthState.mockResolvedValue({token:'fake',userId:'a'});
  vi.stubGlobal('chrome',{runtime:{getManifest:()=>({version:'1.2.3.4'})},storage:{onChanged:{addListener:(fn:any)=>auth.listeners.push(fn)}}});
});
afterEach(()=>vi.unstubAllGlobals());
describe('extension exact ordered batch reuse',()=>{
  it('skips the relay when the only requester cancels while auth is pending',async()=>{
    let finish!:(r:any)=>void;auth.getAuthState.mockImplementationOnce(()=>new Promise(r=>{finish=r;}));
    const controller=new AbortController();
    const promise=translateExtensionBatch('a',['x'],'en','es','watch',controller.signal);
    const rejection=expect(promise).rejects.toMatchObject({name:'AbortError'});
    controller.abort();finish({token:'fake',userId:'a'});await rejection;
    expect(auth.fetch).not.toHaveBeenCalled();
  });

  it('coalesces concurrent exact batches and retains order/context/surface boundaries',async()=>{
    auth.fetch.mockResolvedValue(response(['A','B']));
    const args=['a',['a','b'],'en','es','watch'] as const;
    const first=translateExtensionBatch(args[0],[...args[1]],args[2],args[3],args[4]);
    const second=translateExtensionBatch(args[0],[...args[1]],args[2],args[3],args[4]);
    expect(await Promise.all([first,second])).toEqual([['A','B'],['A','B']]);
    expect(auth.fetch).toHaveBeenCalledTimes(1);
    expect(auth.fetch.mock.calls[0][2].headers).toMatchObject({'X-LP-Client':'extension','X-LP-Surface':'watch'});
    await translateExtensionBatch('a',['a','b'],'en','es','watch');expect(auth.fetch).toHaveBeenCalledTimes(1);
    await translateExtensionBatch('a',['b','a'],'en','es','watch');expect(auth.fetch).toHaveBeenCalledTimes(2);
    await translateExtensionBatch('a',['a','b'],'en','es','reader');expect(auth.fetch).toHaveBeenCalledTimes(3);
  });
  it('does not let a cancelled follower cancel a leader or poison cache',async()=>{
    let finish!:(r:any)=>void;auth.fetch.mockImplementationOnce(()=>new Promise(r=>{finish=r;}));
    const controller=new AbortController();
    const first=translateExtensionBatch('a',['x'],'en','es','watch',controller.signal);
    const second=translateExtensionBatch('a',['x'],'en','es','watch');
    const rejection=expect(first).rejects.toMatchObject({name:'AbortError'});
    await vi.waitFor(()=>expect(auth.fetch).toHaveBeenCalledTimes(1));controller.abort();await rejection;
    finish(response(['X']));expect(await second).toEqual(['X']);
    await translateExtensionBatch('a',['x'],'en','es','watch');expect(auth.fetch).toHaveBeenCalledTimes(1);
  });
  it('fails closed before cache lookup, rejects partial output and does not reuse failures',async()=>{
    auth.fetch.mockResolvedValueOnce(response([])).mockResolvedValue(response(['X']));
    await expect(translateExtensionBatch('a',['x'],'en','es','watch')).rejects.toThrow('Incomplete');
    await translateExtensionBatch('a',['x'],'en','es','watch');
    auth.getAuthState.mockResolvedValue(null);
    await expect(translateExtensionBatch('a',['x'],'en','es','watch')).rejects.toMatchObject({name:'AbortError'});
    expect(auth.fetch).toHaveBeenCalledTimes(2);
  });
  it('invalidates old generation after logout and ignores late leader',async()=>{
    let finish!:(r:any)=>void;auth.fetch.mockImplementationOnce(()=>new Promise(r=>{finish=r;}));
    const result=translateExtensionBatch('a',['x'],'en','es','watch');
    const rejection=expect(result).rejects.toMatchObject({name:'AbortError'});
    await vi.waitFor(()=>expect(auth.fetch).toHaveBeenCalledTimes(1));
    auth.listeners.forEach(fn=>fn({lpv_auth:{oldValue:{userId:'a',token:'fake'},newValue:null}},'local'));
    finish(response(['old']));await rejection;
    auth.fetch.mockResolvedValue(response(['new']));
    expect(await translateExtensionBatch('a',['x'],'en','es','watch')).toEqual(['new']);
    expect(auth.fetch).toHaveBeenCalledTimes(2);
  });
});
