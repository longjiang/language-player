import {afterEach,expect,it,vi} from 'vitest';
import {apiFetch} from '../src/api-fetch';
afterEach(()=>vi.unstubAllGlobals());
it('preserves only the lean inventory capability marker for auth callers',async()=>{
  vi.stubGlobal('chrome',{runtime:{sendMessage:vi.fn(async()=>({ok:true,status:200,text:'{"metadataOnly":true}',metadataOnly:true}))}});
  const res=await apiFetch('https://pythonvps.zerotohero.ca/books?metadataOnly=true');
  expect(res.headers.get('X-LP-Metadata-Only')).toBe('1');
  expect(await res.json()).toEqual({metadataOnly:true});
});
