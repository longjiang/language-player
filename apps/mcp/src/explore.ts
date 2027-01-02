import { reviewExampleMatches,reviewExampleQuery,type ExampleFilters } from '../../../packages/utils/src/review-examples';
import { createHash,randomUUID } from 'node:crypto';
import { isInflectable } from '../../../packages/shared/src/language-data';
import { inflectionEndpoint, inflectionQuery, impliesNoInflection, writtenFormVariants, reduceSearchTerms, extractInflectionSearchForms, mergeDiscoveredSearchTerms } from '../../../packages/utils/src/search-terms';
import type {
  DictionaryEntry,
  InflectedForm,
  LemmatizeResponse,
} from '../../../packages/shared/src/types';

import type { OwnerAdapter } from './owner-adapter';
export type ExplorationTransport=Pick<OwnerAdapter,'analyze'|'examples'>;
export async function tokens(api: ExplorationTransport, l2: string, context: string) {
  if (!context || context.length > 4000) throw Error();
  const result = await api.analyze<LemmatizeResponse>('/lemmatize-normalized', {
    text: context,
    l2,
  });
  if (result.tokens.map((t) => t.text).join('') !== context)
    throw Error('Token alignment unavailable');
  return result.tokens
    .map(({ text, lemmas }, index) => ({ index, text, lemmas: lemmas.slice(0, 5) }))
    .filter((t) => t.lemmas.length);
}
export async function senses(
  api: ExplorationTransport,
  l2: string,
  token: Awaited<ReturnType<typeof tokens>>[number],
) {
  const terms = [...new Set([token.text, ...token.lemmas.map((l) => l.lemma)])].filter(
    (t) => t && t.length <= 100,
  );
  if (!terms.length) throw Error();
  const { results } = await api.analyze<{ results: Record<string, DictionaryEntry[]> }>(
    '/dictionary/lookup-batch',
    { words: terms.map((text) => ({ l2, text })) },
  );
  const found = new Map<string, DictionaryEntry>();
  for (const term of terms)
    for (const entry of Object.hasOwn(results, term) ? (results[term] ?? []) : []) {
      if (entry.id && entry.head) found.set(entry.id, entry);
    }
  return [...found.values()].slice(0, 20).map((e) => ({
    entryId: e.id,
    lemma: e.head,
    definitions: e.definitions,
    definitionLanguage: 'en',
    levels: e.levels ?? null,
    gender: e.classifier?.filter((c) => c.kind === 'gender') ?? null,
    pronunciation: e.pronunciation ?? null,
    partOfSpeech: e.part_of_speech ?? null,
  }));
}
async function requestInflections(api:ExplorationTransport,l2:string,lemma:string,partOfSpeech?:string|null):Promise<unknown>{
  const base=(l2.split('-')[0]??l2).toLowerCase();
  const route=inflectionEndpoint(base);
  if(!route||!lemma||!isInflectable(base)||impliesNoInflection(base,partOfSpeech))return null;
  return api.examples<unknown>(route+'?'+inflectionQuery(lemma,base,partOfSpeech));
}

export async function inflect(api:ExplorationTransport,l2:string,lemma:string,partOfSpeech?:string|null){
  const forms=await requestInflections(api,l2,lemma,partOfSpeech);
  // Same normal provider; preserve every actual row, including any
  // legacy string-only representation, but not explicit error messages.
  return Array.isArray(forms)?forms.filter((f:InflectedForm|string)=>{
    if(typeof f==='string')return Boolean(f)&&f!=='Unsupported language';
    return f&&typeof f.form==='string'&&f.form&&f.table!=='error'&&f.form!=='Unsupported language';
  }):null;
}

export async function deriveReviewExampleTerms(api:ExplorationTransport,l2:string,target:string,forms:string[],includeForms:boolean,entry:Partial<DictionaryEntry>){
  if(!includeForms)return {queryTerms:reviewExampleQuery(l2,target,[],{forms:false,sort:'views'}).terms,formSource:'saved_occurrence'};
  if(!entry.head)return {queryTerms:reviewExampleQuery(l2,target,forms,{forms:true,sort:'views'}).terms,formSource:'saved_forms_fallback'};
  const head=entry.head,exact={...entry,head};
  let raw:unknown=null,providerUnavailable=false;
  try{raw=await requestInflections(api,l2,head,entry.part_of_speech);}
  catch{providerUnavailable=true;}
  const reduced=reduceSearchTerms(head,{variants:writtenFormVariants(exact,l2),inflected:extractInflectionSearchForms(raw,head)});
  const all=mergeDiscoveredSearchTerms(reduced,[target,...forms],head);
  // Normal potential forms, never arbitrary agent-generated search terms.
  // Keep the exact dictionary head even if the saved occurrence is inflected.
  return {queryTerms:reviewExampleQuery(l2,head,all,{forms:true,sort:'views'}).terms,
          formSource:providerUnavailable?'dictionary_written_and_saved_fallback':'dictionary_forms'};
}
export type Search = ExampleFilters;
export async function videos(
  api: ExplorationTransport,
  l2: string,
  target: string,
  forms: string[],
  args: Search,
  policy?:import('../../../packages/utils/src/subs-search').SubtitleSearchPolicy,
) {
  const {terms,path,empty}=reviewExampleQuery(l2,target,forms,args,policy);
  if(empty)return [];
  const rows=await api.examples<Parameters<typeof reviewExampleMatches>[0]>(path);
  return reviewExampleMatches(rows,terms,args,policy).map(({video,line,clip,identity})=>({
    resultId:randomUUID(),title:video.title,line,clip,
    match:clip.timing==='estimated'?null:createHash('sha256').update(identity).digest('hex'),
    category:video.category??null,show:video.tv_show??null,date:video.date??null,views:video.views??null,
    context:video.subs_l2.slice(Math.max(0,video.matchLineIndex-1),video.matchLineIndex+2)
      .map(row=>({time:row.starttime,text:row.line.slice(0,500)}))
  }));
}

import type {
  SketchCollocationsResponse,
  SketchExamplesResponse,
  SketchMistakesResponse,
  SketchThesaurusResponse,
} from '../../../packages/shared/src/types';
import {
  buildExternalSearchLinks,
  isHanScript,
} from '../../../packages/shared/src/external-search';
import { languageNameFromCode } from '../../../packages/utils/src/language';
export function references(term: string, l1: string, l2: string) {
  return buildExternalSearchLinks({
    term,
    l1Code: l1,
    l2Code: l2,
    l2Name: languageNameFromCode(l2),
    l1Han: isHanScript(l1),
    l2Han: isHanScript(l2),
  }).filter((link) => link.url.startsWith('https://'));
}
export const sources = ['examples', 'collocations', 'thesaurus', 'mistakes'] as const;
export async function corpus(
  api: ExplorationTransport,
  l2: string,
  l1: string,
  word: string,
  kind: (typeof sources)[number],
) {
  if (kind === 'mistakes' && l2 !== 'zh') return { kind, available: false };
  const path = '/sketch-engine/' + kind + '?' + new URLSearchParams({ word, l2, l1 });
  switch (kind) {
    case 'examples': {
      const r = await api.examples<SketchExamplesResponse>(path);
      return {
        kind,
        source: r.corpname,
        items: r.examples
          .slice(0, 5)
          .map(({ l2, l1, ref }) => ({ text: l2, translation: l1 ?? null, ref })),
      };
    }
    case 'collocations': {
      const r = await api.examples<SketchCollocationsResponse>(path);
      return {
        kind,
        source: r.corpname,
        items: r.gramrels.slice(0, 6).map((group) => ({
          text: group.description,
          words: group.words.slice(0, 5).map((w) => w.word),
        })),
      };
    }
    case 'thesaurus': {
      const r = await api.examples<SketchThesaurusResponse>(path);
      return {
        kind,
        source: r.corpname,
        items: r.related.slice(0, 10).map((w) => ({ text: w.word, score: w.score })),
      };
    }
    case 'mistakes': {
      const r = await api.examples<SketchMistakesResponse>(path);
      return {
        kind,
        source: r.corpus,
        items: r.mistakes.slice(0, 5).map(({ text, errorType }) => ({ text, errorType })),
      };
    }
  }
}
