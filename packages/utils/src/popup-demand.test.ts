import {describe,expect,it,vi} from 'vitest';
import {coalescedPopupRequest,popupDemandKey,resolvePopupPhraseEntries,uniquePopupPhrases} from './popup-demand';

describe('popup phrase demand',()=>{
  it('dedupes exact ordered phrases; localizes SQL hits in the selected L1, rich only confirmed misses',async()=>{
    const entry={id:'exact',definitions:['English']},localized={id:'exact',definitions:['中文']};
    const cache=new Map<string,typeof entry[]>();
    const prime=vi.fn(async(phrases:string[])=>{
      expect(phrases).toEqual(['hello','missing','unknown']);
      cache.set('hello',[entry]);cache.set('missing',[]);
    });
    const localize=vi.fn(async(values:typeof entry[])=>{expect(values).toEqual([entry]);return [localized];});
    const rich=vi.fn(async(phrase:string)=>{expect(phrase).toBe('missing');return [{id:'rich',definitions:['新词']}];});
    const values=await resolvePopupPhraseEntries(['hello',' hello ','missing',null,'unknown'],{
      signal:new AbortController().signal,read:p=>cache.get(p),primeExact:prime,localizeExact:localize,lookupMissing:rich,
    });
    expect(values).toEqual([localized,{id:'rich',definitions:['新词']}]);
    expect(prime).toHaveBeenCalledTimes(1);expect(localize).toHaveBeenCalledTimes(1);expect(rich).toHaveBeenCalledTimes(1);
    expect(uniquePopupPhrases(['a','A',' a ',5,''])).toEqual(['a','A']);
  });
  it('never begins rich lookup after closing during async exact priming',async()=>{
    const control=new AbortController();let finish!:()=>void;
    const rich=vi.fn(async()=>[]);
    const request=resolvePopupPhraseEntries(['missing'],{
      signal:control.signal,read:()=>[],primeExact:()=>new Promise<void>(r=>{finish=r;}),localizeExact:async()=>[],lookupMissing:rich,
    });
    const rejection=expect(request).rejects.toMatchObject({name:'AbortError'});
    control.abort();finish();await rejection;expect(rich).not.toHaveBeenCalled();
  });
  it('coalesces same request but never contextual surface or L1 variants; follower close preserves leader',async()=>{
    const first=new AbortController(),second=new AbortController();
    let finish!:(value:string)=>void;
    const load=vi.fn(()=>new Promise<string>(resolve=>{finish=resolve;}));
    const key=popupDemandKey('lookup','es','ser','en');
    const a=coalescedPopupRequest(key,first.signal,load),b=coalescedPopupRequest(key,second.signal,load);
    const rejected=expect(a).rejects.toMatchObject({name:'AbortError'});
    await vi.waitFor(()=>expect(load).toHaveBeenCalledTimes(1));
    first.abort();await rejected;
    finish('entry');expect(await b).toBe('entry');expect(load).toHaveBeenCalledTimes(1);
    expect(key).not.toBe(popupDemandKey('lookup','es','ser','es'));
    expect(key).not.toBe(popupDemandKey('lookup','es','ser','en','soy'));
    expect(popupDemandKey('lookup','es','PBR','en','PBR','materiales PBR')).not.toBe(popupDemandKey('lookup','es','PBR','en','PBR','cerveza PBR'));
  });
  it('abandoning before shared dispatch starts no lookup',async()=>{
    const control=new AbortController();
    const load=vi.fn(async()=>1);
    const request=coalescedPopupRequest('pre-dispatch',control.signal,load);
    const rejection=expect(request).rejects.toMatchObject({name:'AbortError'});
    control.abort();await rejection;expect(load).not.toHaveBeenCalled();
  });
});
