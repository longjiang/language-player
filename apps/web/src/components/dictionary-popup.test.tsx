// @vitest-environment jsdom
import { act, render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { DictionaryEntry } from '@langplayer/shared';

const cache = vi.hoisted(() => ({
  entry: undefined as DictionaryEntry | undefined,
  finish: undefined as (() => void) | undefined,
  translate: vi.fn(),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/hooks/use-glyph-lang', () => ({ useGlyphLang: () => 'es' }));
vi.mock('@/hooks/use-popup-translation-preference', () => ({
  usePopupTranslationPreference: () => [true, vi.fn()],
}));
vi.mock('@/hooks/use-saved-words', () => ({ normalizeInstances: () => [] }));
vi.mock('@/hooks/use-srs', () => ({ removeCardFromStorage: vi.fn() }));
vi.mock('@/hooks/use-inflected-search-terms', () => ({
  useInflectedSearchTerms: () => ({ allTerms: [], inflectedTerms: [], loading: false }),
}));
vi.mock('@/providers/saved-words-provider', () => ({
  useSavedWordsContext: () => ({ savedWords: {}, removeSavedWord: vi.fn() }),
}));
vi.mock('@/lib/translate', () => ({ translateText: cache.translate }));
vi.mock('@/lib/dictionary-cache', () => ({
  getCachedEntries: () => cache.entry ? [cache.entry] : undefined,
  bulkLookupWords: () => new Promise<void>(resolve => { cache.finish = resolve; }),
  subscribeToCache: () => () => {},
  setCachedEntries: vi.fn(),
  getL1CachedEntries: () => [],
  setL1CachedEntry: vi.fn(),
}));
vi.mock('@/lib/l1-lookup', () => ({ lookupL1Text: vi.fn() }));
vi.mock('@/components/tokenized-text', () => ({
  TokenizedText: ({ text }: { text: string }) => <span>{text}</span>,
}));
vi.mock('@/components/text-action-menu', () => ({
  TextActionMenu: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('./dictionary-entry-card', () => ({
  DictionaryEntryCard: ({ entry }: { entry: DictionaryEntry }) => <div>{entry.definitions[0]}</div>,
}));
vi.mock('./speak-button', () => ({ SpeakButton: () => null }));
vi.mock('./save-button', () => ({ SaveButton: () => null }));
vi.mock('./ai-explanation', () => ({ AiExplanation: () => null }));
vi.mock('@/components/dictionary/external-search', () => ({ ExternalSearch: () => null }));
vi.mock('@/components/dictionary/corpus/corpus-panel', () => ({ CorpusPanel: () => null }));
vi.mock('@/components/video/subs-search-results', () => ({ SubsSearchResults: () => null }));
vi.mock('@/components/inflection-table', () => ({ InflectionTable: () => null }));

import { DictionaryPopup } from './dictionary-popup';

it('keeps the translated Context mounted while the dictionary request resolves', async () => {
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    disconnect() {}
  });
  const view = render(
    <DictionaryPopup token={{ text: 'conocemos', lemmas: [] }} l1Code="en" l2Code="es"
      context={{ form: 'conocemos', text: 'Ya conocemos la historia.' }}
      readerTranslation="We already know the story." onClose={() => {}} />,
  );
  try {
    const original = view.getByText('We already know the story.');
    expect(view.getByText('Ya conocemos la historia.')).toBeTruthy();
    expect(view.getByRole('tabpanel', { name: 'review.context_label' }).contains(original)).toBe(true);
    expect(view.queryByRole('tab', { name: 'label.videos' })).toBeNull();
    expect(view.queryByText('to know')).toBeNull();

    await act(async () => {
      cache.entry = { id: '1', kind: 'dictionary', head: 'conocemos', part_of_speech: 'verb', definitions: ['to know'] } as DictionaryEntry;
      cache.finish?.();
    });

    expect(view.getByText('to know')).toBeTruthy();
    expect(view.getByRole('tab', { name: 'label.videos' })).toBeTruthy();
    expect(view.getByText('We already know the story.')).toBe(original);
    expect(cache.translate).not.toHaveBeenCalled();
  } finally {
    view.unmount();
    vi.unstubAllGlobals();
  }
});
