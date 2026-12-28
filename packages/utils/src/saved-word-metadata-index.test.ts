import { describe, expect, it, vi } from 'vitest';
import { compactSavedWordMetadata, fetchExactSavedWordMetadata, fetchSavedWordMetadataVersion, SavedWordMetadataVersionChanged } from './saved-word-metadata-index';
const signal=new AbortController().signal;
const response=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
describe('versioned metadata-only transport',()=>{
  it('normalizes curriculum scale/value and independently confirms POS/level',()=>{
    expect(compactSavedWordMetadata({part_of_speech:'det',levelAvailable:false,levels:[]})).toMatchObject({part_of_speech:'det',posAvailable:true,levelAvailable:false,levels:null});
    expect(compactSavedWordMetadata({levels:[{scale:'hsk_2025',value:'3'}]})).toMatchObject({levelAvailable:true,levels:[{numeric:3}]});
    expect(compactSavedWordMetadata({part_of_speech:[] })).toBeNull();
  });
  it('sends only bounded exact ID aliases and validates every result',async()=>{
    const mock=vi.fn(async()=>response({version:'v',results:{'id-1':{part_of_speech:'det',levels:null},'id-2':null}}));
    const data=await fetchExactSavedWordMetadata([{id:'id-1',forms:[' head ','head','form','ignored']},{id:'id-2',forms:[]}],'es','http://fixture-one','v',signal,mock as typeof fetch);
    expect(data['id-1']).toMatchObject({part_of_speech:'det',levels:null});
    expect(data['id-2']).toBeNull();
    const body=JSON.parse((mock.mock.calls as unknown as [string,RequestInit][])[0]![1].body as string);
    expect(body).toEqual({l2:'es',version:'v',candidates:[{id:'id-1',forms:['head','form']},{id:'id-2',forms:[]}]});
    const partial=vi.fn(async()=>response({version:'v',results:{}}));
    await expect(fetchExactSavedWordMetadata([{id:'id-1',forms:[]}],'es','http://fixture-two','v',signal,partial as typeof fetch)).rejects.toThrow('Incomplete');
  });
  it('invalidates a changed dataset token and negotiates old-server fallback',async()=>{
    const changed=vi.fn(async()=>response({version:'new',results:{}}));
    await expect(fetchExactSavedWordMetadata([{id:'id-1',forms:[]}],'es','http://fixture-three','old',signal,changed as typeof fetch)).rejects.toBeInstanceOf(SavedWordMetadataVersionChanged);
    const noRoute=vi.fn(async()=>response({},404));
    expect(await fetchSavedWordMetadataVersion('es','http://old-fixture',signal,noRoute as typeof fetch)).toBeNull();
    expect(await fetchSavedWordMetadataVersion('es','http://old-fixture',signal,noRoute as typeof fetch)).toBeNull();
    expect(noRoute).toHaveBeenCalledTimes(1);
    const server=vi.fn(async()=>response({version:'v2'}));
    expect(await fetchSavedWordMetadataVersion('es','http://current-fixture',signal,server as typeof fetch)).toBe('v2');
    expect(await fetchSavedWordMetadataVersion('es','http://current-fixture',signal,server as typeof fetch)).toBe('v2');
    expect(server).toHaveBeenCalledTimes(1);
  });
});
