import { describe,it,expect,vi } from 'vitest';
import { cachedPopupTranslation, parseContextLemma, parseContextLemmaPos, contextLemmaKey, storeContextLemma, readContextLemma, popupLookupTexts, popupLookupKey, storePopupResult, readPopupResult, relevantPopupFallback } from './popup-lookup-cache';
import type { DictionaryEntry } from '@langplayer/shared';
const card = (head:string, match_type:DictionaryEntry['match_type']) => ({head,match_type,id:head} as DictionaryEntry);
describe('popup session lookup',()=>{
 it('keeps L1 and surface result identities separate',()=>{
   const key=popupLookupKey('es','en','velas',['vela']);
   storePopupResult(key,{entries:[card('vela','exact')],recovered:['vela']});
   expect(readPopupResult(key)?.recovered).toEqual(['vela']);
   expect(readPopupResult(popupLookupKey('es','fr','velas',['vela']))).toBeUndefined();
   const inSentence=contextLemmaKey('es','en','velas','Había velas.');
   storeContextLemma(inSentence,{lemma:'vela',pos:'noun',entries:[card('vela','exact')]});
   expect(readContextLemma(inSentence)?.pos).toBe('noun');
   expect(readContextLemma(contextLemmaKey('es','en','velas','Tú velas.'))).toBeUndefined();
 });
 it('deduplicates repeated translations, but retries failed translations',async()=>{
   const load=vi.fn(async()=> 'wild ducks');
   await Promise.all([cachedPopupTranslation('patos silvestres','en','es',load),cachedPopupTranslation('patos silvestres','en','es',load)]);
   expect(load).toHaveBeenCalledTimes(1);
   const fail=vi.fn(async()=>null);
   await cachedPopupTranslation('otra','en','es',fail);
   await cachedPopupTranslation('otra','en','es',fail);
   expect(fail).toHaveBeenCalledTimes(2);
 });
 it('checks exact singular alternative without fuzzy compound matches',()=>{
   expect(popupLookupTexts('es','silvestres',['silvestr'])).toEqual(['silvestr','silvestre','silvestres']);
   expect(relevantPopupFallback([card('reducidor silvestre','fuzzy'),card('silvestre','lemma')],'es').map(e=>e.head)).toEqual(['silvestre']);
 });
 it('parses validated dictionary citation forms including phrases',()=>{
   expect(parseContextLemma('LEMMA: estar por\nThis means...')).toBe('estar por');
   expect(parseContextLemma('LEMMA: vela | noun\nCandle.')).toBe('vela');
   expect(parseContextLemmaPos('LEMMA: vela | noun\nCandle.')).toBe('noun');
   expect(parseContextLemma('LEMMA: gis\nChalk.')).toBe('gis');
   expect(parseContextLemma('LEMMA: {"invalid": true}\n')).toBeNull();
 });
});
