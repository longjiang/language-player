import type { DictionaryEntry, GeneratedCardExplanation } from '@langplayer/shared';
type PopupResult = { entries: DictionaryEntry[]; recovered: string[] | null; generatedExplanation?: GeneratedCardExplanation };
const results = new Map<string, PopupResult>();
const contextual = new Map<string,{lemma:string;pos?:string;entries:DictionaryEntry[]}>();
export const contextLemmaKey = (l2:string,l1:string,surface:string,context:string) => JSON.stringify([l2,l1,surface,context]);
export const readContextLemma = (key:string) => contextual.get(key);
export function storeContextLemma(key:string,value:{lemma:string;pos?:string;entries:DictionaryEntry[]}) { boundedSet(contextual,key,value); }
const translations = new Map<string, Promise<string | null>>();
/** Only send a bounded window around the selected source form. */
export function boundedPopupContext(context: string | undefined, surface: string): string {
  const text = context?.trim() ?? '';
  const chars = Array.from(text);
  if (chars.length <= 1200) return text;
  const match = text.indexOf(surface);
  const start = match >= 0 ? Math.max(0, Math.min(Array.from(text.slice(0, match)).length - 600, chars.length - 1200)) : 0;
  return chars.slice(start, start + 1200).join('');
}
/** Word-only cache may contain old AI cards; never use them for a contextual lookup. */
export function popupDictionaryCacheEntries(entries: DictionaryEntry[] | undefined): DictionaryEntry[] | undefined {
  return entries?.filter(entry => entry.dictionary?.id !== 'llm');
}
export const popupLookupKey = (l2:string,l1:string,word:string,lemmas:string[],context?:string) => JSON.stringify([l2,l1,word,lemmas,boundedPopupContext(context,word)]);
export function popupGeneratedExplanation(key:string, entryId?:string):string|undefined {
  const value=results.get(key)?.generatedExplanation;
  return entryId && value?.entryId===entryId ? value.text : undefined;
}
function boundedSet<T>(map:Map<string,T>,key:string,value:T) {
  if (map.size >= 256 && !map.has(key)) map.delete(map.keys().next().value!);
  map.set(key,value);
}
export const readPopupResult = (key:string) => results.get(key);
export function storePopupResult(key:string,value:PopupResult) {
  if (value.entries.length) boundedSet(results,key,value);
}
export function cachedPopupTranslation(context:string,l1:string,l2:string,ownerId:string|null,load:()=>Promise<string|null|undefined>) {
  if (!ownerId) return Promise.resolve(null);
  const key = JSON.stringify([ownerId,context,l1,l2]);
  const saved=translations.get(key);
  if (saved) return saved;
  const request=Promise.resolve().then(load).then(value=>{
    if (!value || value===context) { translations.delete(key); return null; }
    return value;
  },()=>{translations.delete(key);return null;});
  boundedSet(translations,key,request);
  return request;
}
/** The machine-readable first line of a contextual Explain response. */
export function parseContextLemma(text:string):string|null {
  const match=text.match(/^\s*LEMMA:\s*([^\r\n]+)\r?\n/i);
  const lemma=match?.[1]?.split("|")[0]?.trim().replace(/^[`*"']+|[`*"']+$/g,'').trim();
  return lemma && lemma.length<=100 && /^[\p{L}\p{M}][\p{L}\p{M}\s'’.-]*$/u.test(lemma) ? lemma : null;
}
export function parseContextLemmaPos(text:string):string|undefined {
  const match = text.match(/^\s*LEMMA:[^\r\n|]+\|\s*([a-z ]+)\r?\n/i);
  return match?.[1]?.trim().toLowerCase();
}
/** Only the assistant display/copy boundary strips protocol metadata.
 * Keep raw streamed/cache content intact for parseContextLemma and history.
 * Hold an unfinished leading prefix until we can distinguish it from prose. */
export function contextualLemmaDisplayText(text:string,streaming=false):string {
  const candidate=text.trimStart();
  const lead='LEMMA:';
  if(streaming&&lead.toLowerCase().startsWith(candidate.toLowerCase()))return '';
  if(!/^LEMMA:/i.test(candidate))return text;
  const end=candidate.indexOf('\n');
  if(end<0)return '';
  return candidate.slice(end+1).replace(/^(?:[ \t]*\r?\n)+/,'');
}
export const contextualLemmaInstruction = '\n\nStart the response with one plain-text line exactly in the format LEMMA: <dictionary citation form of the selected word or expression IN THIS SENTENCE> | <English part of speech, e.g. noun, adjective, verb, phrase>. For a plural noun use its singular, for an inflected verb its infinitive, for a fixed phrase its canonical phrase. Ignore a proposed dictionary head if it does not fit the selected text. Do not translate the lemma. Then explain normally.';

/** The fallback endpoint may return substring-only guesses for spaced languages. */
export function relevantPopupFallback(entries:DictionaryEntry[],l2:string) {
  return ['zh','lzh','ja','th','lo','km','my'].includes(l2.split('-')[0]!) ? entries : entries.filter(e=>e.match_type!=='fuzzy');
}
/** Exact-head tests only. Spanish plural forms may have lost the final e in
 * automatic stemming. Check both possible singulars without accepting fuzzy hits. */
export function popupLookupTexts(l2:string,surface:string,lemmas:string[]) {
  const variants = l2.split('-')[0]==='es' && /^\p{L}{4,}s$/u.test(surface) && lemmas.some(l=>l===surface.slice(0,-2))
    ? [surface.slice(0,-1)] : [];
  return [...new Set([...lemmas,...variants,surface])];
}
