// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  autocomplete: vi.fn(),
  doSearch: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  usePathname: () => '/en/es/dictionary',
  useRouter: () => ({ push: vi.fn() }),
  useParams: () => ({}),
}));
vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({ l1: { code: 'en' }, l2: { code: 'es' } }),
}));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/lib/language-data', () => ({
  languageName: () => 'Spanish', baseCode: (code: string) => code,
}));
vi.mock('@/providers/dictionary-provider', async () => {
  const { useState } = await import('react');
  return {
    useDictionaryContext: () => {
      const [query, setQuery] = useState('');
      const [autocompleteOpen, setAutocompleteOpen] = useState(false);
      return {
        query, setQuery, autocompleteOpen, setAutocompleteOpen,
        loading: false, detailHead: null, cameFromSearch: false,
        sidebarSource: null, sidebarOpen: false, setSidebarOpen: vi.fn(),
        setMobileSidebarOpen: vi.fn(), setCameFromSearch: vi.fn(),
        setDetailHead: vi.fn(), doSearch: mocks.doSearch, handleSearch: vi.fn(),
        clearSearch: () => setQuery(''),
      };
    },
  };
});
vi.mock('@langplayer/api-client', () => ({
  useDictionary: () => ({ autocomplete: mocks.autocomplete }),
}));
vi.mock('@/lib/logger', () => ({ log: vi.fn(), logwarn: vi.fn() }));
vi.mock('@/components/dictionary/word-list-sidebar', () => ({
  isSidebarAvailable: () => false,
}));
vi.mock('@/components/dictionary/word-list', () => ({
  WordList: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('@/components/dictionary-entry-card', () => ({
  DictionaryEntryCard: ({ entry }: { entry: { head: string } }) => <div>{entry.head}</div>,
}));
vi.mock('@/lib/word-list-navigation', () => ({
  buildEntryRouteWithList: vi.fn(), entryToNavItem: vi.fn(), setWordListNav: vi.fn(),
}));

import { PersistentSearchBar } from './persistent-search-bar';

afterEach(() => { cleanup(); vi.useRealTimers(); vi.clearAllMocks(); });

it('retains the dictionary search textbox and clears a pending autocomplete without reshowing results', async () => {
  vi.useFakeTimers();
  let resolve!: (value: { results: { id: number, head: string }[] }) => void;
  mocks.autocomplete.mockImplementation(() => new Promise(r => { resolve = r; }));
  const view = render(<PersistentSearchBar />);
  const input = view.getByRole('textbox', { name: 'placeholder.dictionary_search' }) as HTMLInputElement;
  fireEvent.change(input, { target: { value: 'hola' } });
  await act(async () => vi.advanceTimersByTimeAsync(250));
  expect(mocks.autocomplete).toHaveBeenCalledWith('hola', 'es', true);
  fireEvent.click(view.getByRole('button', { name: 'action.clear' }));
  expect(input.value).toBe('');
  expect(document.activeElement).toBe(input);
  await act(async () => resolve({ results: [{ id: 1, head: 'hola' }] }));
  expect(view.queryByText('hola')).toBeNull();
  fireEvent.change(input, { target: { value: 'pasar' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(mocks.doSearch).toHaveBeenCalledWith('pasar');
});
