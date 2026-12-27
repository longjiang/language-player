import type { DictionaryEntry } from './types';
import { formatNumericLevel, primaryScale, shouldShowLevel } from './levels';
import { WORD_LIST_POS_KEYS } from './word-list';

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
};

/** Filter using only exact metadata already available to the list. Missing
 * metadata stays visible (and flagged as unclassified), allowing normal
 * viewport enrichment without fetching the entire saved collection. */
export function matchSavedWordFilters(
  filters: SavedWordFilters, l2: string, date: number | undefined,
  entry?: DictionaryEntry | null, now = new Date(),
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
  if (filters.pos) {
    const raw = entry?.part_of_speech?.trim().toLowerCase().replace(/ /g, '_');
    if (!raw) unknown = true;
    else {
      const pos = POS_ALIASES[raw] ?? raw;
      const normalized = WORD_LIST_POS_KEYS.some(p => p === pos) ? pos : 'other';
      if (normalized !== filters.pos) return mismatch;
    }
  }
  if (filters.level) {
    const levels = entry?.levels?.filter(l => l.numeric >= 1 && l.numeric <= 7 && shouldShowLevel(l, l2));
    if (!levels?.length) unknown = true;
    else if (!levels.some(l => formatNumericLevel(l.numeric, primaryScale(l2)).short === filters.level)) return mismatch;
  }
  return { matches: true, unknown };
}
