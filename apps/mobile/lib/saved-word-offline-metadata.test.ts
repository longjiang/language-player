import { describe, expect, it, vi } from 'vitest';
const mock=vi.hoisted(()=>{
 const rows=[
  {row_id:'w1',entry_id:'w1',head:'foo',dictionary_id:'wiktionary',pos:'determiner',levels_json:null,level_basis:null},
  {row_id:'w2',entry_id:'w2',head:'bar',dictionary_id:'wiktionary',pos:'noun',levels_json:JSON.stringify([{scale:'cefr',value:'C1',numeric:5}]),level_basis:'provisional'},
  {row_id:'w3',entry_id:'w3',head:'baz',dictionary_id:'wiktionary',pos:null,levels_json:JSON.stringify([{scale:'hsk',value:2,numeric:2}]),level_basis:'curriculum'},
  {row_id:'w4',entry_id:'w9',head:'bad',dictionary_id:'wiktionary',pos:'noun',levels_json:null,level_basis:null},
 ];
 const state={dictVersion:'dictionary-a',bandVersion:'bands-a',bandInstalled:true};
 const dict={
  getFirstAsync:vi.fn(async()=>({version:state.dictVersion})),
  getAllAsync:vi.fn(async(_q:string,ids:string[])=>rows.filter(r=>ids.includes(r.row_id))),
  closeAsync:vi.fn(async()=>{}),
  execAsync:vi.fn(async()=>{}),
 };
 const band={
  getFirstAsync:vi.fn(async(q:string)=>q.includes('hsk_meta')?{cnt:0}:{band_version:state.bandVersion,ladder_version:'ladder-a',has_bands:1,banded_entries:2}),
  getAllAsync:vi.fn(async(q:string,ids:string[])=>q.includes('band_entry')&&ids.includes('w1')?[{key:'w1',band:2,source:'fixture'}]:[]),
  closeAsync:vi.fn(async()=>{}),
 };
 return {dict,band,state};
});
vi.mock('expo-file-system',()=>({
 Paths:{document:{uri:'file:///synthetic/'}},
 File:class { name:string; constructor(_dir:string,name:string){this.name=name;} get exists(){return this.name.startsWith('dict_')||mock.state.bandInstalled;} },
 Directory:class { create(){} },
}));
vi.mock('expo-sqlite',()=>({openDatabaseAsync:async(name:string)=>name.startsWith('bands_')?mock.band:mock.dict}));
vi.mock('@/lib/logger',()=>({dictDbLogger:{log:()=>{},logwarn:()=>{},logerr:()=>{}},bandSidecarLogger:{log:()=>{},logwarn:()=>{}}}));
import {getOfflineSavedWordFilterMetadata,getOfflineSavedWordMetadataVersion} from './dictionary-db';
import {closeBandSidecar} from './band-sidecar';

const candidates=[{id:'w1',forms:['foo']},{id:'w2',forms:['bar']},{id:'w3',forms:['baz']},{id:'w4',forms:['bad']},{id:'w5',forms:['missing']}];
describe('installed dictionary metadata projection',()=>{
 it('selects only exact metadata in SQL, overlays versioned bands, preserves curriculum, omits mismatches',async()=>{
  const version=await getOfflineSavedWordMetadataVersion('es');
  expect(version).toBeTruthy();
  const result=await getOfflineSavedWordFilterMetadata('es',candidates,version!);
  expect(result.w1.part_of_speech).toBe('determiner');
  expect(result.w1.levels?.[0].numeric).toBe(2);
  expect(result.w2.levels).toEqual([]); // deliberate unclassified tail
  expect(result.w3.levels?.[0].value).toBe(2); // numeric curriculum value retained
  expect(result.w4).toBeUndefined();expect(result.w5).toBeUndefined();
  const query=mock.dict.getAllAsync.mock.calls[0][0];
  expect(query).toContain("json_extract(entry_json, '$.part_of_speech')");
  expect(query).not.toContain('$.definitions');
  expect(mock.dict.execAsync).not.toHaveBeenCalled(); // no rich definitions backfill
 });
 it('missing or changed sidecar is partial, not Unknown; stale tokens rejected',async()=>{
  const version=await getOfflineSavedWordMetadataVersion('es');
  await closeBandSidecar('es');
  mock.state.bandInstalled=false;
  const partialVersion=await getOfflineSavedWordMetadataVersion('es');
  expect(partialVersion).not.toBe(version);
  expect(await getOfflineSavedWordFilterMetadata('es',candidates,version!)).toEqual({});
  const partial=await getOfflineSavedWordFilterMetadata('es',candidates,partialVersion!);
  expect(partial.w1).toEqual({part_of_speech:'determiner',levelAvailable:false});
  expect(partial.w2.levels).toBeUndefined();
  expect(partial.w3.levels?.[0].numeric).toBe(2);
 });
});
