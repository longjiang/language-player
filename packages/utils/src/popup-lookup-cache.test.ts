import { describe,it,expect,vi } from 'vitest';
import { boundedPopupContext, popupDictionaryCacheEntries, popupGeneratedExplanation, cachedPopupTranslation, parseContextLemma, parseContextLemmaPos, contextualLemmaDisplayText, contextLemmaKey, storeContextLemma, readContextLemma, popupLookupTexts, popupLookupKey, storePopupResult, readPopupResult, relevantPopupFallback } from './popup-lookup-cache';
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
   await Promise.all([cachedPopupTranslation('patos silvestres','en','es','owner-a',load),cachedPopupTranslation('patos silvestres','en','es','owner-a',load)]);
   expect(load).toHaveBeenCalledTimes(1);
   const fail=vi.fn(async()=>null);
   await cachedPopupTranslation('otra','en','es','owner-a',fail);
   await cachedPopupTranslation('otra','en','es','owner-a',fail);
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

describe('contextual lemma display boundary',()=>{
 it('suppresses split streaming first line without exposing partial header',()=>{
   for(const chunk of ['', 'L', 'LE', 'LEMMA', 'LEMMA:', 'LEMMA: chino | no'])expect(contextualLemmaDisplayText(chunk,true)).toBe('');
   expect(contextualLemmaDisplayText('LEMMA: chino | noun\n',true)).toBe('');
   expect(contextualLemmaDisplayText('LEMMA: chino | noun\n\nThis means',true)).toBe('This means');
 });
 it('hides leading metadata from completed/cached text but preserves body and parser input',()=>{
   const raw='\nLEMMA: chino | noun\r\n\r\nA noun.\nLEMMA: ordinary text in body';
   expect(contextualLemmaDisplayText(raw)).toBe('A noun.\nLEMMA: ordinary text in body');
   expect(parseContextLemma(raw)).toBe('chino');
   expect(parseContextLemmaPos(raw)).toBe('noun');
   expect(contextualLemmaDisplayText('Lemma is a citation form.')).toBe('Lemma is a citation form.');
   expect(contextualLemmaDisplayText('Lem',false)).toBe('Lem');
   expect(contextualLemmaDisplayText('Lemon',true)).toBe('Lemon');
   expect(contextualLemmaDisplayText('LEMMA: chino | noun')).toBe('');
 });
});

it('popup translation guest and other owner scopes cannot reuse cached results',async()=>{const load=vi.fn(async()=> 'test');await cachedPopupTranslation('scope','en','es','a',load);expect(await cachedPopupTranslation('scope','en','es',null,load)).toBeNull();expect(load).toHaveBeenCalledTimes(1);await cachedPopupTranslation('scope','en','es','b',load);expect(load).toHaveBeenCalledTimes(2);});


it('isolates generated bundles by context and matching card; ignores old generic AI cache hits',()=>{
 const technical=popupLookupKey('es','en','PBR',['PBR'],'materiales PBR y sombras');
 const beer=popupLookupKey('es','en','PBR',['PBR'],'cerveza PBR');
 const generated={...card('PBR','exact'),id:'es-context-a',dictionary:{id:'llm',name:'AI',version:'v1'}};
 const real={...card('hola','exact'),dictionary:{id:'wiktionary',name:'Wiktionary',version:'2026'}};
 storePopupResult(technical,{entries:[generated],recovered:['PBR'],generatedExplanation:{entryId:generated.id,text:'Physically based rendering.'}});
 expect(popupGeneratedExplanation(technical,generated.id)).toBe('Physically based rendering.');
 expect(popupGeneratedExplanation(beer,generated.id)).toBeUndefined();
 expect(popupGeneratedExplanation(technical,real.id)).toBeUndefined();
 expect(popupDictionaryCacheEntries([generated,real])).toEqual([real]);
 const window=boundedPopupContext('前'.repeat(1500)+'PBR'+'后'.repeat(1500),'PBR');
 expect(Array.from(window)).toHaveLength(1200);
 expect(window).toContain('PBR');
});
