import {describe,it,expect,vi} from 'vitest';
import { LevelTestCognateScreenManager, buildLevelTestCognatePrompt, parseLevelTestCognateVerdicts, levelTestCognateKey, levelTestTransparentLatin } from './level-test-cognates';
import type {LevelTestItem} from '@langplayer/shared';
const pair={l1:'en',l2:'es',l1Name:'English',l2Name:'Spanish'};
const item=(head:string,definition:string):LevelTestItem=>({id:head,head,band:4,entry:{definitions:[definition]}});
const words=[item('fotocopia','photocopy'),item('tuerca','nut')];
describe('cognate batch screening',()=>{
 it('asks about actual L1/L2, multiple choice pronunciation and alternate meanings',()=>{
   const text=buildLevelTestCognatePrompt(pair,[{...words[0]!,entry:{definitions:['copy','photocopy']}}]);
   expect(text).toContain('English (en)');expect(text).toContain('Spanish (es)');
   expect(text).toContain('four-choice');expect(text).toContain('different scripts');expect(text).toContain('photocopy');
 });
 it('rejects missing, duplicate, malformed or non-binary indexed verdicts',()=>{
   for(const v of ['{}','{"verdicts":[[0,"photocopy",1]]}','{"verdicts":[[0,"photocopy",1],[0,"nut",0]]}','{"verdicts":[[0,"photocopy",2],[1,"nut",0]]}','{"verdicts":[[0,"photocopy",1],[2,"nut",0]]}','{"verdicts":[[0,"photocopy",1],[1,"nut",true]]}'])expect(parseLevelTestCognateVerdicts(v,2)).toBeNull();
   expect(parseLevelTestCognateVerdicts('{"verdicts":[[1,"nut",0],[0,"photocopy",1]]}',2)).toEqual([true,false]);
 });
 it('rejects copied target-script evidence for an English learner',()=>{
   const ko={...pair,l2:'ko',l2Name:'Korean'};
   const heads=[item('커피','coffee')];
   expect(parseLevelTestCognateVerdicts('{"verdicts":[[0,"커피",1]]}',1,ko,heads)).toBeNull();
   expect(parseLevelTestCognateVerdicts('{"verdicts":[[0,"coffee",1]]}',1,ko,heads)).toEqual([true]);
   expect(parseLevelTestCognateVerdicts('{"verdicts":[[0,"fotocopia",1]]}',1,pair,[words[0]!])).toEqual([true]);
 });
 it('uses clear Latin spelling variants as a narrow positive signal even if the model misses',()=>{
   expect(levelTestTransparentLatin('asfixiar','to asphyxiate, suffocate')).toBe(true);
   expect(levelTestTransparentLatin('batalla','battle')).toBe(true);
   expect(levelTestTransparentLatin('fotocopia','photocopy')).toBe(true);
   expect(levelTestTransparentLatin('tuerca','nut')).toBe(false);
   expect(levelTestTransparentLatin('vender','sell')).toBe(false);
   expect(parseLevelTestCognateVerdicts('{"verdicts":[[0,"battle",0]]}',1,pair,[item('batalla','battle')])).toEqual([true]);
 });
 it('batches, persists both verdicts, keeps cache scope per pair and definition',async()=>{
   let entries:Record<string,boolean>={};
   const transport=vi.fn(async ()=> '{"verdicts":[[0,"photocopy",1],[1,"nut",0]]}');
   const storage={load:()=>entries,save:(next:Record<string,boolean>)=>{entries=next;}};
   const manager=new LevelTestCognateScreenManager(transport,storage);
   const out=await manager.screen(pair,words);
   expect(out.rejectedHeads).toEqual(['fotocopia']);expect(out.items.map(x=>x.head)).toEqual(['tuerca']);
   expect(transport).toHaveBeenCalledTimes(1);expect(Object.values(entries).sort()).toEqual([false,true]);
   const reloaded=new LevelTestCognateScreenManager(transport,storage);
   expect(await reloaded.screen(pair,words)).toEqual(out);expect(transport).toHaveBeenCalledTimes(1);
   expect(levelTestCognateKey({...pair,l1:'fr'},words[0]!)).not.toBe(levelTestCognateKey(pair,words[0]!));
   expect(levelTestCognateKey(pair,item('fotocopia','another definition'))).not.toBe(levelTestCognateKey(pair,words[0]!));
   await reloaded.screen({...pair,l1:'fr'},words);expect(transport).toHaveBeenCalledTimes(2);
 });
 it('retries malformed output without server cache and never treats unknown as passed',async()=>{
   const transport=vi.fn(async (_prompt:string,_options:{cache:boolean;maxTokens:number})=> '{}');const save=vi.fn();
   const manager=new LevelTestCognateScreenManager(transport,{load:()=>({}),save});
   await expect(manager.screen(pair,words)).rejects.toThrow('incomplete verdicts');
   expect(transport).toHaveBeenCalledTimes(2);expect(transport.mock.calls[1]?.[1]).toMatchObject({cache:false});expect(save).not.toHaveBeenCalled();
 });

 it('salvages a valid French pool when English borrowing evidence copies the French head',async()=>{
   const french={...pair,l2:'fr',l2Name:'French'};
   const pool=[item('plume','feather'),item('écriture','writing'),item('habitation','dwelling'),item('gâteau','cake')];
   const results=[
     '{"verdicts":[[0,"plume",1],[1,"writing",0],[2,"habitation",1],[3,"cake",0]]}',
     '{"verdicts":[[0,"plume",1],[1,"habitation",1]]}'
   ];
   let entries:Record<string,boolean>={};
   const transport=vi.fn(async (_prompt:string,_options:{cache:boolean;maxTokens:number})=> results.shift()!);
   const storage={load:()=>entries,save:(next:Record<string,boolean>)=>{entries=next;}};
   const manager=new LevelTestCognateScreenManager(transport,storage);
   const out=await manager.screen(french,pool);
   expect(out.items.map(i=>i.head)).toEqual(['écriture','gâteau']);
   expect(out.rejectedHeads).toEqual(['plume','habitation']);
   expect(transport).toHaveBeenCalledTimes(2);
   expect(transport.mock.calls[1]?.[0]).toContain('plume');
   expect(transport.mock.calls[1]?.[0]).not.toContain('écriture');
   expect(transport.mock.calls[1]?.[1]).toMatchObject({cache:false});
   expect(entries[levelTestCognateKey(french,pool[0]!)]).toBeUndefined();
   expect(entries[levelTestCognateKey(french,pool[1]!)]).toBe(false);
   expect(Object.keys(entries)).toHaveLength(2);
 });
 it('retries only duplicate, invalid or missing IDs and preserves reindexing',async()=>{
   const pool=[...words,item('cuchara','spoon'),item('jabón','soap')];
   const replies=[
     '{"verdicts":[[0,"photocopy",1],[1,"nut",0],[1,"nut",0],[2,"spoon",true],[7,"bad",0]]}',
     '{"verdicts":[[0,"nut",0],[1,"spoon",0],[2,"soap",0]]}'
   ];
   const transport=vi.fn(async (_prompt:string,_options:{cache:boolean;maxTokens:number})=>replies.shift()!);
   const save=vi.fn();
   const manager=new LevelTestCognateScreenManager(transport,{load:()=>({}),save});
   const out=await manager.screen(pair,pool);
   expect(out.items.map(i=>i.head)).toEqual(['tuerca','cuchara','jabón']);
   expect(out.rejectedHeads).toEqual(['fotocopia']);
   expect(transport.mock.calls[1]?.[0]).not.toContain('fotocopia');
   expect(save.mock.calls[0]?.[0]).toMatchObject({[levelTestCognateKey(pair,pool[1]!)]:false,[levelTestCognateKey(pair,pool[0]!)]:true});
 });
 it('uses valid first-pass rows even when retry transport fails without caching unknowns',async()=>{
   const first=vi.fn()
     .mockResolvedValueOnce('{"verdicts":[[1,"nut",0]]}')
     .mockRejectedValueOnce(new Error('network down'));
   const save=vi.fn();
   const manager=new LevelTestCognateScreenManager(first,{load:()=>({}),save});
   const result=await manager.screen(pair,words);
   expect(result.items.map(i=>i.head)).toEqual(['tuerca']);
   expect(result.rejectedHeads).toEqual(['fotocopia']);
   expect(save.mock.calls[0]?.[0]).toEqual({[levelTestCognateKey(pair,words[1]!)]:false});
 });
 it('keeps valid snapshot marker only for the matching pair and source',async()=>{
   const transport=vi.fn(async()=> '{"verdicts":[[0,"nut",0]]}');
   const manager=new LevelTestCognateScreenManager(transport,{load:()=>({}),save:vi.fn()});
   const marked={...words[1]!,cognateScreenKey:levelTestCognateKey(pair,words[1]!)};
   expect((await manager.screen(pair,[marked])).items).toEqual([marked]);expect(transport).not.toHaveBeenCalled();
   await manager.screen({...pair,l1:'fr'},[marked]);expect(transport).toHaveBeenCalledTimes(1);
 });
});
