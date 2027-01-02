import { reviewExampleMatches,reviewExampleQuery,type ExampleFilters } from '../../../packages/utils/src/review-examples';
import { createHash,randomUUID } from 'node:crypto';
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
  }));
}
export async function inflect(api: ExplorationTransport, l2: string, lemma: string) {
  const routes: Record<string, string> = {
    ja: 'jpn',
    ko: 'kor',
    en: 'eng',
    it: 'ita',
    de: 'deu',
    es: 'spa',
    fr: 'fra',
    nl: 'nld',
    ru: 'rus',
    uk: 'ukr',
  };
  const lang = routes[l2];
  if (!lang || !lemma) return null;
  const route =
    l2 === 'ja'
      ? 'japanese'
      : l2 === 'ko'
        ? 'korean'
        : ['uk', 'ru'].includes(l2)
          ? 'pymorphy'
          : 'pattern';
  const forms = await api.examples<InflectedForm[]>(
    '/inflect-' + route + '?' + new URLSearchParams({ lang, text: lemma }),
  );
  return Array.isArray(forms) ? forms.filter((f) => f.form).slice(0, 100) : null;
}
export type Search = ExampleFilters;
export async function videos(
  api: ExplorationTransport,
  l2: string,
  target: string,
  forms: string[],
  args: Search,
) {
  const {terms,path}=reviewExampleQuery(l2,target,forms,args);
  const rows=await api.examples<Parameters<typeof reviewExampleMatches>[0]>(path);
  return reviewExampleMatches(rows,terms,args).map(({video,line,clip,identity})=>({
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
