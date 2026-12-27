// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useSavedWordFilterScan } from './use-saved-word-filter-scan';
import { useSavedWordFilterScan as useNativeSavedWordFilterScan } from '../../../mobile/hooks/use-saved-word-filter-scan';
import { EMPTY_SAVED_WORD_FILTERS, SAVED_WORD_UNKNOWN_LEVEL, SAVED_WORD_UNKNOWN_POS, type SavedWordFilters } from '@langplayer/shared';
import type { SavedWordFilterCandidate } from '@langplayer/utils';

const roster = Array.from({ length: 160 }, (_, i) => ({ id: String(i), forms: ['word-' + i] }));
const date = () => Date.now();
const candidate = (word: typeof roster[number]) => word;
const noMeta = () => undefined;
const unknown: SavedWordFilters = { ...EMPTY_SAVED_WORD_FILTERS, level: SAVED_WORD_UNKNOWN_LEVEL };
const resolve = (words: readonly SavedWordFilterCandidate[]) => Object.fromEntries(words.map(w => [
  w.id, Number(w.id) >= 150 ? null : { part_of_speech: Number(w.id) < 80 ? 'noun' : null, levels: Number(w.id) < 80 ? [{ scale: 'cefr' as const, value: 'B2', numeric: 5 }] : null },
]));

describe.each([['web', useSavedWordFilterScan], ['native', useNativeSavedWordFilterScan]] as const)('%s Saved Words matching-page scan hook', (_platform, useScan) => {
  it('auto-scans an empty first batch, pages later matches, and resets on search/filter change', async () => {
    const fetchBatch = vi.fn(async (words: readonly SavedWordFilterCandidate[]) => resolve(words));
    const { result, rerender } = renderHook(({ filters, query }: { filters: SavedWordFilters; query: string }) => useScan(
      roster.filter(w => w.forms[0]?.includes(query)), filters, 'es', 'es:en', query,
      noMeta, date, candidate, fetchBatch,
    ), { initialProps: { filters: unknown, query: '' } });
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
      expect(result.current.words).toHaveLength(48);
    });
    expect(result.current.words[0]?.id).toBe('80');
    expect(result.current.words.at(-1)?.id).toBe('127');
    expect(result.current.hasMore).toBe(true);
    expect(fetchBatch.mock.calls.every(([batch]) => batch.length <= 16)).toBe(true);
    act(() => { result.current.loadMore(); result.current.loadMore(); });
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
      expect(result.current.words).toHaveLength(70);
      expect(result.current.unavailableCount).toBe(10);
    });
    expect(result.current.words.at(-1)?.id).toBe('149');
    expect(result.current.hasMore).toBe(false);
    rerender({ filters: unknown, query: 'word-149' });
    await waitFor(() => expect(result.current.words.map(w => w.id)).toEqual(['149']));
    rerender({ filters: EMPTY_SAVED_WORD_FILTERS, query: '' });
    expect(result.current.words).toHaveLength(160);
    rerender({ filters: unknown, query: '' });
    await waitFor(() => expect(result.current.words).toHaveLength(48));
  });
  it('auto-scans and pages a rare Unknown POS without selecting a level', async () => {
    const posUnknown = { ...EMPTY_SAVED_WORD_FILTERS, pos: SAVED_WORD_UNKNOWN_POS };
    const fetchBatch = vi.fn(async (words: readonly SavedWordFilterCandidate[]) => resolve(words));
    const { result, rerender } = renderHook(({ filters }: { filters: SavedWordFilters }) => useScan(
      roster, filters, 'es', 'es:en', '', noMeta, date, candidate, fetchBatch,
    ), { initialProps: { filters: posUnknown } });
    await waitFor(() => expect(result.current.words).toHaveLength(48));
    expect(result.current.words[0]?.id).toBe('80');
    expect(result.current.words.at(-1)?.id).toBe('127');
    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.words).toHaveLength(70));
    expect(result.current.unavailableCount).toBe(10);
    rerender({ filters: { ...EMPTY_SAVED_WORD_FILTERS, pos: 'noun' } });
    await waitFor(() => expect(result.current.words[0]?.id).toBe('0'));
    expect(result.current.words).toHaveLength(48);
  });
  it('aborts an actually in-flight request and ignores its late completion after Reset', async () => {
    const pending: { signal: AbortSignal; finish: () => void }[] = [];
    const fetchBatch = vi.fn((words: readonly SavedWordFilterCandidate[], signal: AbortSignal) =>
      new Promise<ReturnType<typeof resolve>>(done => pending.push({ signal, finish: () => done(resolve(words)) })));
    const { result, rerender } = renderHook(({ filters }: { filters: SavedWordFilters }) => useScan(
      roster, filters, 'es', 'es:en', '', noMeta, date, candidate, fetchBatch,
    ), { initialProps: { filters: unknown } });
    await waitFor(() => expect(pending).toHaveLength(1));
    rerender({ filters: EMPTY_SAVED_WORD_FILTERS });
    expect(pending[0]?.signal.aborted).toBe(true);
    await act(async () => { pending[0]?.finish(); });
    expect(result.current.words).toHaveLength(160);
    rerender({ filters: unknown });
    // Stale resolved metadata must not skip the first candidate batch.
    await waitFor(() => expect(pending).toHaveLength(2));
  });
  it('stops on failure until retry and resets after criteria change', async () => {
    let signal: AbortSignal | undefined;
    const fetchBatch = vi.fn(async (words: readonly SavedWordFilterCandidate[], s: AbortSignal) => {
      signal = s;
      if (fetchBatch.mock.calls.length === 1) throw new Error('temporary');
      return resolve(words);
    });
    const { result, rerender } = renderHook(({ filters }: { filters: SavedWordFilters }) => useScan(
      roster, filters, 'es', 'es:en', '', noMeta, date, candidate, fetchBatch,
    ), { initialProps: { filters: unknown } });
    await waitFor(() => expect(result.current.error).toBe(true));
    expect(fetchBatch).toHaveBeenCalledTimes(1);
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.words).toHaveLength(48));
    rerender({ filters: EMPTY_SAVED_WORD_FILTERS });
    expect(signal?.aborted).toBe(true);
    expect(result.current.words).toHaveLength(160);
  });
});
