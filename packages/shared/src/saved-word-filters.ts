import type { DictionaryEntry } from './types';
import { formatLevel, formatNumericLevel, primaryScale, shouldShowLevel } from './levels';
import { WORD_LIST_POS_KEYS } from './word-list';

export const SAVED_WORD_UNKNOWN_LEVEL = '__unknown__';
export const SAVED_WORD_UNKNOWN_POS = '__unknown__';
export const SAVED_WORD_FILTER_BATCH = 16;
export const SAVED_WORD_FILTER_PAGE = 48;
export type SavedWordFilterMetadata = Pick<DictionaryEntry, 'part_of_speech' | 'levels'> & {
  posAvailable?: boolean; levelAvailable?: boolean;
};
export const SAVED_WORD_METADATA_BATCH = 512;
export function unavailableSavedWordMetadata(filters: SavedWordFilters, metadata: SavedWordFilterMetadata | null | undefined): boolean {
  return !!((filters.pos && (!metadata || metadata.posAvailable === false)) || (filters.level && (!metadata || metadata.levelAvailable === false)));
}
export type SavedWordDateFilter = '' | 'today' | 'earlier' | '7' | '30';
export interface SavedWordFilters {
  pos: string;
  level: string;
  date: SavedWordDateFilter;
}
export const EMPTY_SAVED_WORD_FILTERS: SavedWordFilters = { pos: '', level: '', date: '' };

export function savedWordLevelOptions(l2: string): string[] {
  return [...new Set(Array.from({ length: 7 }, (_, i) => formatNumericLevel(i + 1, primaryScale(l2)).short))];
}

export function hasSavedWordFilters(filters: SavedWordFilters): boolean {
  return Boolean(filters.pos || filters.level || filters.date);
}

const POS_ALIASES: Record<string, string> = {
  n: 'noun', v: 'verb', adj: 'adjective', adv: 'adverb', pron: 'pronoun',
  intj: 'interjection', conj: 'conjunction', prep: 'adposition', preposition: 'adposition',
  det: 'determiner', num: 'numeral', aux: 'auxiliary', part: 'particle',
};

/** Filter using only exact metadata already available to the list. Missing
 * dates stay visible (and flagged as unclassified). POS and level filters
 * are strict; unavailable entries are not genuine Unknown results. */
export function matchSavedWordFilters(
  filters: SavedWordFilters, l2: string, date: number | undefined,
  entry?: SavedWordFilterMetadata | null, now = new Date(),
): { matches: boolean; unknown: boolean } {
  let unknown = false;
  const mismatch = { matches: false, unknown: false };
  if (filters.date) {
    if (date == null || !Number.isFinite(date)) unknown = true;
    else {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      if (filters.date === 'today' && date < start.getTime()) return mismatch;
      if (filters.date === 'earlier' && date >= start.getTime()) return mismatch;
      if (filters.date === '7' || filters.date === '30') {
        start.setDate(start.getDate() - (Number(filters.date) - 1));
        if (date < start.getTime()) return mismatch;
      }
    }
  }
  // An absent entry is not an entry with no assigned metadata. Never
  // classify an unloaded or unresolvable record as genuine Unknown.
  if (unavailableSavedWordMetadata(filters, entry)) return { matches: false, unknown: true };
  if (filters.pos) {
    const raw = entry?.part_of_speech?.trim().toLowerCase().replace(/ /g, '_');
    if (filters.pos === SAVED_WORD_UNKNOWN_POS) {
      if (raw) return mismatch;
    } else {
      if (!raw) return mismatch;
      const pos = POS_ALIASES[raw] ?? raw;
      const normalized = WORD_LIST_POS_KEYS.some(p => p === pos) ? pos : 'other';
      if (normalized !== filters.pos) return mismatch;
    }
  }
  if (filters.level) {
    if (!entry) return { matches: false, unknown: true };
    const levels = (entry.levels ?? []).map(l => ({...l,numeric:formatLevel(l).numeric ?? 0})).filter(l => l.numeric >= 1 && l.numeric <= 7 && shouldShowLevel(l, l2));
    if (filters.level === SAVED_WORD_UNKNOWN_LEVEL) {
      if (levels.length) return mismatch;
    } else if (!levels.some(l => formatNumericLevel(l.numeric, primaryScale(l2)).short === filters.level)) return mismatch;
  }
  return { matches: true, unknown };
}

/** Walk the sorted full roster, not just the visible/virtualized rows. Only a
 * small pending batch may be resolved at once; continue until the requested
 * number of verified matches is reached. A null metadata value is a completed
 * but unavailable exact-ID lookup; undefined is not yet attempted. */
export function projectSavedWordFilterPage<W>(
  roster: readonly W[],
  filters: SavedWordFilters,
  l2: string,
  metadata: (word: W) => SavedWordFilterMetadata | null | undefined,
  date: (word: W) => number | undefined,
  matchLimit = SAVED_WORD_FILTER_PAGE,
  batchLimit = SAVED_WORD_FILTER_BATCH,
  now = new Date(),
): { words: W[]; pending: W[]; unknownCount: number; unavailableCount: number; hasMore: boolean } {
  const words: W[] = [];
  const pending: W[] = [];
  let unknownCount = 0;
  let unavailableCount = 0;
  let scanned = 0;
  const metadataFilter = Boolean(filters.level || filters.pos);
  for (const word of roster) {
    if (metadataFilter && (words.length >= matchLimit || pending.length >= batchLimit)) break;
    scanned++;
    const entry = metadataFilter ? metadata(word) : undefined;
    const savedDate = date(word);
    if (metadataFilter && entry == null) {
      // Check the remaining criteria before doing any dictionary work.
      if (!matchSavedWordFilters({ ...filters, level: '', pos: '' }, l2, savedDate, entry, now).matches) continue;
      if (entry === undefined) pending.push(word);
      else unavailableCount++;
      continue;
    }
    if (metadataFilter && unavailableSavedWordMetadata(filters, entry)) {
      if (matchSavedWordFilters({ ...filters, level: '', pos: '' }, l2, savedDate, entry, now).matches) unavailableCount++;
      continue;
    }
    const result = matchSavedWordFilters(filters, l2, savedDate, entry, now);
    if (result.matches) {
      words.push(word);
      if (result.unknown) unknownCount++;
    }
  }
  return { words, pending, unknownCount, unavailableCount, hasMore: scanned < roster.length };
}
