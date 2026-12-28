// @vitest-environment jsdom
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SavedWordsPage from './page';

const fixture = vi.hoisted(() => {
  const roster = Array.from({ length: 160 }, (_, i) => ({
    id: 'w' + i, forms: ['word-' + i], date: new Date(2026, 0, 1).getTime() - i,
  }));
  const store = { es: roster };
  const getSavedWords = () => roster;
  const getCard = () => undefined;
  const fetchBatch = vi.fn(async (batch: readonly { id: string }[]) => Object.fromEntries(batch.map(w => {
    const i = Number(w.id.slice(1));
    return [w.id, i >= 150 ? null : { part_of_speech: i < 80 ? 'noun' : null, levels: i < 80 ? [{ scale: 'cefr', value: 'B2', numeric: 5 }] : null }];
  })));
  return { roster, store, getSavedWords, getCard, fetchBatch };
});
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/providers/language-provider', () => ({ useLanguage: () => ({ l1: { code: 'en' }, l2: { code: 'es' } }) }));
vi.mock('@/providers/saved-words-provider', () => ({ useSavedWordsContext: () => ({
  savedWords: fixture.store, getSavedWords: fixture.getSavedWords, clearSavedWords: vi.fn(), loaded: true, metadataOwnerScope: 'anonymous',
}) }));
vi.mock('@/providers/srs-provider', () => ({ useSrs: () => ({ getCard: fixture.getCard }) }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/hooks/use-review-counts', () => ({ useReviewCounts: () => ({
  loaded: true, counts: { newCount: 0, againCount: 0, reviewCount: 0 }, totalDue: 0, reviewHref: '/en/es/review',
}) }));
vi.mock('@/lib/language-data', () => ({ languageName: () => 'Spanish' }));
vi.mock('@/lib/api-url', () => ({ PYTHON_API_URL: 'http://fixture' }));
vi.mock('@/lib/logger', () => ({ log: vi.fn() }));
vi.mock('@/hooks/use-saved-words', () => ({ normalizeInstances: () => [] }));
vi.mock('@/components/dictionary/saved-word-entry-card', () => ({
  SavedWordEntryCard: ({ word }: { word: { id: string; forms: string[] } }) =>
    <article data-testid="saved-card">{word.forms[0]}</article>,
}));
vi.mock('@/components/ui/popover', () => ({
  Popover: ({ children }: React.PropsWithChildren) => <>{children}</>,
  PopoverTrigger: ({ children }: React.PropsWithChildren) => <>{children}</>,
  PopoverContent: () => null,
}));
vi.mock('@/components/ui/dialog', () => ({
  Dialog: ({ open, children }: React.PropsWithChildren<{open:boolean}>) => open ? <section>{children}</section> : null,
  DialogContent: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
  DialogHeader: ({ children }: React.PropsWithChildren) => <header>{children}</header>,
  DialogTitle: ({ children }: React.PropsWithChildren) => <h2>{children}</h2>,
  DialogDescription: ({ children }: React.PropsWithChildren) => <p>{children}</p>,
  DialogFooter: ({ children }: React.PropsWithChildren) => <footer>{children}</footer>,
}));
vi.mock('@langplayer/utils', async importOriginal => ({
  ...await importOriginal<object>(),
  cachedSavedWordFilterEntry: () => undefined,
  fetchSavedWordFilterMetadata: fixture.fetchBatch,
  fetchSavedWordMetadataVersion: async()=>'fixture-v1',
  fetchExactSavedWordMetadata: fixture.fetchBatch,
}));

describe('Saved Words level filter scroll integration', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('selects Unknown, discovers sparse matches, loads more on sentinel, and resets', async () => {
    let onIntersection: IntersectionObserverCallback | undefined;
    class Observer {
      constructor(callback: IntersectionObserverCallback) { onIntersection = callback; }
      observe() {}
      disconnect() {}
    }
    vi.stubGlobal('IntersectionObserver', Observer);
    render(<SavedWordsPage />);
    expect(screen.getAllByTestId('saved-card')).toHaveLength(160);
    fireEvent.click(screen.getByRole('button', { name: 'label.filters' }));
    expect(screen.getAllByRole('option', { name: 'label.unknown' })).toHaveLength(2);
    const selector = screen.getAllByRole('combobox')[1]!;
    fireEvent.change(selector, { target: { value: '__unknown__' } });
    fireEvent.click(screen.getByRole('button', { name: 'action.close' }));
    await waitFor(() => expect(screen.getAllByTestId('saved-card')).toHaveLength(48));
    expect(screen.getAllByTestId('saved-card')[0]?.textContent).toBe('word-80');
    expect(screen.getAllByTestId('saved-card').at(-1)?.textContent).toBe('word-127');
    expect(onIntersection).toBeDefined();
    act(() => onIntersection?.([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver));
    await waitFor(() => expect(screen.getAllByTestId('saved-card')).toHaveLength(70));
    expect(screen.getAllByTestId('saved-card').at(-1)?.textContent).toBe('word-149');
    expect(screen.getByText(/msg.saved_words_filter_unavailable/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'action.load_more' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'label.filters' }));
    fireEvent.click(screen.getByRole('button', { name: 'action.reset' }));
    fireEvent.click(screen.getByRole('button', { name: 'action.close' }));
    expect(screen.getAllByTestId('saved-card')).toHaveLength(160);
    fireEvent.click(screen.getByRole('button', { name: 'label.filters' }));
    fireEvent.change(screen.getAllByRole('combobox')[0]!, { target: { value: '__unknown__' } });
    fireEvent.click(screen.getByRole('button', { name: 'action.close' }));
    await waitFor(() => expect(screen.getAllByTestId('saved-card')).toHaveLength(48));
    expect(screen.getAllByTestId('saved-card')[0]?.textContent).toBe('word-80');
    act(() => onIntersection?.([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver));
    await waitFor(() => expect(screen.getAllByTestId('saved-card')).toHaveLength(70));
    expect(screen.getAllByTestId('saved-card').at(-1)?.textContent).toBe('word-149');
  });
});
