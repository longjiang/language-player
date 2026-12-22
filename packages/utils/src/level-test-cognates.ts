/** SPEC-127: batched, pair-specific lexical transparency screening. */
import type { LevelTestItem } from '@langplayer/shared';
import { md5 } from './md5';
import { levelTestSourceDefinition } from './level-test';
import type { LevelTestChoiceTransport } from './level-test-choices';

export interface LevelTestCognatePair {
  l1: string;
  l2: string;
  l1Name: string;
  l2Name: string;
}

type CandidateSource = { head: string; pos?: string; meanings: string[] };
type ScreenCache = Record<string, boolean>;
export interface LevelTestCognateStorage {
  load(): ScreenCache;
  save(entries: ScreenCache): void | Promise<void>;
}

function source(item: LevelTestItem): CandidateSource {
  return { head: item.head, pos: item.pos, meanings: [
    levelTestSourceDefinition(item),
    ...(item.entry?.definitions ?? []).slice(1, 4).map(text => String(text).trim().slice(0, 200)),
  ].filter(Boolean) };
}

export function levelTestCognateKey(pair: LevelTestCognatePair, item: LevelTestItem): string {
  return 'cognate-v1:' + md5(JSON.stringify([pair.l1, pair.l2, source(item)]));
}

export function buildLevelTestCognatePrompt(pair: LevelTestCognatePair, items: LevelTestItem[]): string {
  return [
    'Identify transparent vocabulary that would give away an answer in a four-choice placement test.',
    `Target headwords are in ${pair.l2Name} (${pair.l2}). The learner and the answer choices are in ${pair.l1Name} (${pair.l1}). Dictionary meanings below are in English.`,
    `For every headword, find the closest meaningful equivalent in **${pair.l1Name}**, considering all supplied senses. Write that equivalent in ${pair.l1Name}, NOT ${pair.l2Name}. Do not simply copy the input headword. It can be identical only if that exact word is actually familiar in ${pair.l1Name}.`,
    'Exclude only when a reader could readily recognize that correct option by its spelling, pronunciation, familiar loanword, or transparent cognate even without prior knowledge of the target word. Consider transliterations and common sound/spelling or suffix shifts (f/ph, c/k/qu, -mente/-ly, -idad/-ity). Recognizability when shown the cognate matters, not ability to translate unaided. For different scripts, compare the spoken/transliterated headword too (e.g. Russian такси /taksi/ → English taxi; Korean 버스 /beoseu/ → English bus).',
    'Do not exclude weak, purely historical or coincidental similarities, broad shared roots that do not reveal meaning, or words that require knowledge of target-language grammar. Do not exclude simply because the word can be translated or because it is recognizable to a speaker of a third language. The equivalent and headword themselves must actually resemble one another. Obvious misleading false friends may also be excluded.',
    `Return JSON only: {"verdicts":[[0,"actual ${pair.l1Name} equivalent",0],[1,"recognizable ${pair.l1Name} cognate",1],...]}. Each row is [input index, meaningful equivalent written in ${pair.l1Name} (or empty string if none), 1 if transparent and 0 if keep]. There must be exactly one row per input index; every excluded item must name its recognizable ${pair.l1Name} counterpart.`,
    JSON.stringify(items.map((item, id) => ({id, ...source(item)}))),
  ].join('\n');
}

/** Conservative positive signal for clear Latin-script spelling variants. */
function foldLatin(text: string): string {
  return text.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '')
    .replace(/ph/g, 'f').replace(/y/g, 'i').replace(/([a-z])\1+/g, '$1');
}
export function levelTestTransparentLatin(head: string, option: string): boolean {
  const h = foldLatin(head);
  if (!/^[a-z]{4,}$/.test(h)) return false;
  for (const raw of option.match(/\p{L}+/gu) ?? []) {
    const w = foldLatin(raw);
    if (!/^[a-z]{4,}$/.test(w) || Math.abs(h.length - w.length) > 4) continue;
    let previous = new Array<number>(w.length + 1).fill(0);
    for (const ch of h) {
      const current = [0];
      for (let i=0;i<w.length;i++) current.push(ch === w[i] ? previous[i]! + 1 : Math.max(previous[i+1]!, current[i]!));
      previous = current;
    }
    const shared = previous[previous.length-1]!;
    if (shared / Math.max(h.length,w.length) >= .6 && shared / Math.min(h.length,w.length) >= .75) return true;
  }
  return false;
}
function directEnglishGlossClue(item: LevelTestItem): boolean {
  return source(item).meanings.some(gloss => gloss.split(/[,;|]/).some(sense => {
    const first = sense.trim().replace(/^(?:to|a|an|the)\s+/i, '').match(/^\p{L}+/u)?.[0] ?? '';
    return levelTestTransparentLatin(item.head,first);
  }));
}

/** Validate explicit, complete indexed verdicts. Missing/duplicate IDs fail closed. */
export function parseLevelTestCognateVerdicts(raw: string, count: number, pair?: LevelTestCognatePair, items?: LevelTestItem[]): boolean[] | null {
  try {
    const start = raw.indexOf('{'), end = raw.lastIndexOf('}');
    if (start < 0 || end <= start) return null;
    const out = JSON.parse(raw.slice(start, end + 1))?.verdicts;
    if (!Array.isArray(out) || out.length !== count) return null;
    const found = new Map<number, boolean>();
    for (const row of out) {
      if (!Array.isArray(row) || row.length !== 3 || !Number.isInteger(row[0]) ||
          row[0] < 0 || row[0] >= count || found.has(row[0]) ||
          (typeof row[1] !== 'string' || (row[2] !== 0 && row[2] !== 1) || (row[2] === 1 && !row[1].trim()))) return null;
      if (pair?.l1 === 'en' && pair.l2 !== 'en' && row[2] === 1 && items) {
        const evidence = row[1].toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').trim();
        const candidate = items[row[0]]!;
        const foldedHead = candidate.head.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').trim();
        // English verdict evidence cannot be another-script transliteration
        // or a copied L2 head absent from the supplied English meanings.
        if (!/^[\x20-\x7e]+$/.test(evidence) || (evidence === foldedHead &&
            !source(candidate).meanings.some(gloss => gloss.toLowerCase().includes(evidence)))) return null;
      }
      const englishClue = pair?.l1 === 'en' && pair.l2 !== 'en' && items && directEnglishGlossClue(items[row[0]]!);
      found.set(row[0], row[2] === 1 || !!englishClue);
    }
    return Array.from({length:count}, (_, i) => found.get(i)!);
  } catch { return null; }
}

export class LevelTestCognateScreenManager {
  private cache: ScreenCache;
  private chain: Promise<unknown> = Promise.resolve();
  constructor(private transport: LevelTestChoiceTransport, private storage: LevelTestCognateStorage,
    private cacheLimit = 6000) {
    this.cache = storage.load();
  }

  screen(pair: LevelTestCognatePair, items: LevelTestItem[]): Promise<{items: LevelTestItem[]; rejectedHeads: string[]}> {
    const task = this.chain.then(() => this.screenOnce(pair, items));
    this.chain = task.catch(() => undefined);
    return task;
  }

  private async screenOnce(pair: LevelTestCognatePair, items: LevelTestItem[]) {
    const keyed = items.map(item => ({item, key: levelTestCognateKey(pair, item)}));
    const unknown = [...new Map(keyed.filter(({item,key}) => item.cognateScreenKey !== key &&
      typeof this.cache[key] !== 'boolean').map(entry => [entry.key, entry])).values()];
    // Initial pool fits within one batch; limit pathological old/sparse pools.
    for (let i = 0; i < unknown.length; i += 35) {
      const group = unknown.slice(i, i + 35);
      const prompt = buildLevelTestCognatePrompt(pair, group.map(({item}) => item));
      let verdicts: boolean[] | null = null;
      for (let attempt = 0; attempt < 2 && !verdicts; attempt++) {
        const raw = await this.transport(prompt + (attempt ? `\nPrevious output was invalid. Every excluded item must name its recognizable equivalent specifically in ${pair.l1Name}; don't copy ${pair.l2Name} headwords. Return a complete indexed verdict for every candidate.` : ''),
          {cache: attempt === 0, maxTokens: 1800});
        verdicts = parseLevelTestCognateVerdicts(raw, group.length, pair, group.map(({item}) => item));
      }
      if (!verdicts) throw new Error('cognate screening returned incomplete verdicts');
      group.forEach(({key}, index) => { this.cache[key] = verdicts![index]!; });
    }
    const rejectedHeads: string[] = [];
    const accepted: LevelTestItem[] = [];
    for (const {item,key} of keyed) {
      if (this.cache[key] === true) rejectedHeads.push(item.head);
      else if (this.cache[key] === false || item.cognateScreenKey === key) accepted.push({...item, cognateScreenKey:key});
      else throw new Error('cognate screening verdict missing');
    }
    if (unknown.length) {
      const keys = Object.keys(this.cache);
      for (const key of keys.slice(0, Math.max(0, keys.length - this.cacheLimit))) delete this.cache[key];
      try { await this.storage.save({...this.cache}); } catch { /* in-memory cache remains */ }
    }
    return {items: accepted, rejectedHeads};
  }
}
