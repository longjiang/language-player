// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

const covers = vi.hoisted(() => ({
  renderTiles: false,
  renderLocal: false,
  show: (_keys: string[]) => {},
}));
vi.mock('react-native', () => {
  const element = ({ children }: { children?: React.ReactNode }) => React.createElement('div', null, children);
  return {
    View: element, Text: element,
    Image: ({ source }: {source?: {uri?: string}}) => React.createElement('img', {src: source?.uri}),
    ActivityIndicator: ({accessibilityLabel}: {accessibilityLabel?: string}) =>
      React.createElement('span', {'aria-label': accessibilityLabel || 'spinner'}),
    Platform: { OS: 'ios' }, Alert: { alert: vi.fn() },
    // Render the actual shelf component's computed data and header. We do not
    // emulate native virtualization or trigger signed-cover requests.
    FlatList: ({ data, ListHeaderComponent, renderItem, onViewableItemsChanged }: {
      data: { key: string; type: string }[]; ListHeaderComponent: React.ReactNode;
      renderItem: (args: {item: {key: string; type: string}}) => React.ReactNode;
      onViewableItemsChanged: (args: {viewableItems: {item: {key: string; type: string}}[]}) => void;
    }) => {
      covers.show = keys => onViewableItemsChanged({viewableItems: data.filter(item => keys.includes(item.key)).map(item => ({item}))});
      return React.createElement('div', null, ListHeaderComponent, data.map(item =>
        React.createElement('div', {key: item.key, 'data-testid': item.key},
          ((covers.renderTiles && item.type === 'remote') || (covers.renderLocal && item.type === 'local')) ? renderItem({item}) : item.key)));
    },
  };
});
vi.mock('@/components/ui/search-bar', () => ({
  SearchBar: ({ value, onChangeText, placeholder }: { value: string; onChangeText: (value: string) => void; placeholder: string }) =>
    React.createElement('input', { 'aria-label': placeholder, value, onChange: (event: React.ChangeEvent<HTMLInputElement>) => onChangeText(event.target.value) }),
}));
vi.mock('lucide-react-native', () => {
  const icon = () => null;
  return { ArrowDownUp: icon, ChevronDown: icon, BookOpen: icon, Check: icon, Cloud: icon, CloudDownload: icon, MoreVertical: icon, Trash2: icon, TriangleAlert: icon, Upload: icon };
});
vi.mock('@/components/ui/menu-view', () => ({
  MenuView: ({ actions, onPressAction }: { actions: { id: string; title: string }[]; onPressAction?: (event: { nativeEvent: { event: string } }) => void }) =>
    React.createElement('div', null, actions.map(action =>
      React.createElement('button', { key: action.id, onClick: () => onPressAction?.({ nativeEvent: { event: action.id } }) }, action.title))),
}));
vi.mock('@/components/ui/pressable', () => ({ Pressable: ({children}: {children?: React.ReactNode}) => covers.renderTiles ? React.createElement('div', null, children) : null }));
vi.mock('@/components/ui/button', () => ({ Button: () => null, buttonTextClass: () => '' }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string, values?: { count?: number }) => key === 'msg.pdf_page_count' ? `${values?.count} pages` : key }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ l1Lang: { direction: 'ltr' } }) }));
vi.mock('@/hooks/use-palette', () => ({ usePalette: () => ({ mutedForeground: 'muted', highlightForeground: 'highlight' }) }));
vi.mock('@/hooks/use-responsive', () => ({ useResponsive: () => ({ width: 820 }) }));
vi.mock('@langplayer/utils', () => ({ baseCode: (code: string) => code.split('-')[0], BOOK_IMPORT_FORMATS: ['epub', 'pdf'] }));
vi.mock('@langplayer/shared', () => import('../../../packages/shared/src/ebook-shelf'));
vi.mock('@/lib/theme-colors', () => ({ ICON_MUTED: 'gray', ICON_DESTRUCTIVE: 'red', ICON_ON_PRIMARY: 'on-primary' }));
vi.mock('@/lib/book-cover-cache', () => ({ getBookCover: vi.fn(), discardBookCover: vi.fn() }));

import { EpubBookshelf } from '../components/reader/EpubBookshelf';
import { getBookCover } from '@/lib/book-cover-cache';

type Props = React.ComponentProps<typeof EpubBookshelf>;
const localBooks = [
  { id: 'a', fileName: 'Cien años de soledad.epub', bookTitle: 'One Hundred Years of Solitude', author: 'García Márquez', publicationYear: 1967, language: 'es' },
  { id: 'b', fileName: 'Otro.epub', language: 'es' },
  { id: 'foreign', fileName: 'Cien años.epub', language: 'fr' },
] as Props['books'];
const remoteBooks = [
  { sha256: 'uno', title: 'Diego Rivera', bookTitle: 'Diego', author: 'Jonah Winter', publicationYear: 1991, kind: 'ebook', l2: 'es' },
  { sha256: 'dos', title: 'Palacio de las Bellas Artes', kind: 'ebook', l2: 'es' },
  { sha256: 'foreign', title: 'Diego Rivera', kind: 'ebook', l2: 'fr' },
  { sha256: 'image', title: 'Diego Rivera', kind: 'image', l2: 'es' },
] as Props['remoteBooks'];
function open(overrides: Partial<Props> = {}) {
  render(React.createElement(EpubBookshelf, {
    books: localBooks, remoteBooks, l2Code: 'es', l2Name: 'Spanish',
    loading: false, openingId: null, onOpenBook: vi.fn(),
    onRemoveBook: vi.fn(), onRemoveBooks: vi.fn(), onAddBook: vi.fn(), ...overrides,
  }));
  return screen.getByLabelText('placeholder.filter_books_metadata');
}
afterEach(() => {cleanup(); covers.renderTiles = false; covers.renderLocal = false; vi.mocked(getBookCover).mockReset();});

describe('native ebook shelf filtering', () => {
  it('combines PDF source pages with online-only and omits unknown/non-PDF counts', () => {
    covers.renderTiles = true;
    covers.renderLocal = true;
    open({
      books: [
        { ...localBooks[0], format: 'pdf', fileName: 'a.pdf', pdfPageCount: 40 },
        { ...localBooks[1], pdfPageCount: 99 },
      ],
      remoteBooks: [
        { ...remoteBooks![0]!, mime: 'application/pdf', pdfPageCount: 120 },
        { ...remoteBooks![1]!, mime: 'application/pdf' },
      ],
    });
    expect(screen.getByText('40 pages')).toBeTruthy();
    expect(screen.getByText('120 pages · msg.online_only')).toBeTruthy();
    expect(screen.getByText('msg.online_only')).toBeTruthy();
    expect(screen.queryByText('99 pages')).toBeNull();
  });

  it('retains a remote-only match and excludes unrelated, foreign and image rows', () => {
    const input = open();
    fireEvent.change(input, { target: { value: '  DIEGO ' } });
    expect(screen.queryByTestId('remote-uno')).not.toBeNull();
    expect(screen.queryByTestId('remote-dos')).toBeNull();
    expect(screen.queryByTestId('remote-foreign')).toBeNull();
    expect(screen.queryByTestId('remote-image')).toBeNull();
    expect(screen.queryByTestId('local-a')).toBeNull();
    expect(screen.queryByText('msg.no_results')).toBeNull();
  });

  it('retains a matching local file but hides unrelated online-only items', () => {
    const input = open();
    fireEvent.change(input, { target: { value: 'AÑOS' } }); // decomposed ñ
    expect(screen.queryByTestId('local-a')).not.toBeNull();
    expect(screen.queryByTestId('local-b')).toBeNull();
    expect(screen.queryByTestId('local-foreign')).toBeNull();
    expect(screen.queryByTestId('remote-uno')).toBeNull();
    expect(screen.queryByTestId('remote-dos')).toBeNull();
  });

  it('only shows no results when neither pool matches and restores both on clear', () => {
    const input = open();
    fireEvent.change(input, { target: { value: 'not found' } });
    expect(screen.queryByText('msg.no_results')).not.toBeNull();
    expect(screen.queryByTestId('remote-uno')).toBeNull();
    expect(screen.queryByTestId('local-a')).toBeNull();
    fireEvent.change(input, { target: { value: '' } });
    expect(screen.queryByText('msg.no_results')).toBeNull();
    expect(screen.queryByTestId('remote-uno')).not.toBeNull();
    expect(screen.queryByTestId('remote-dos')).not.toBeNull();
    expect(screen.queryByTestId('local-a')).not.toBeNull();
    expect(screen.queryByTestId('local-b')).not.toBeNull();
  });
});

it('searches bibliographic title, author and year on both local and remote books', () => {
  const input = open();
  fireEvent.change(input, { target: { value: 'García 1967 solitude' } });
  expect(screen.queryByTestId('local-a')).not.toBeNull();
  expect(screen.queryByTestId('remote-uno')).toBeNull();
  fireEvent.change(input, { target: { value: 'Winter 1991 Diego' } });
  expect(screen.queryByTestId('local-a')).toBeNull();
  expect(screen.queryByTestId('remote-uno')).not.toBeNull();
});

it('sorts one combined native shelf by title, author and year through the menu', () => {
  open();
  const cards = () => screen.getAllByTestId(/^(local|remote)-/).map(card => card.getAttribute('data-testid'));
  fireEvent.click(screen.getByRole('button', { name: 'sort.title' }));
  expect(cards()).toEqual(['remote-uno', 'local-a', 'local-b', 'remote-dos']);
  fireEvent.click(screen.getByRole('button', { name: 'sort.author' }));
  expect(cards().slice(0, 2)).toEqual(['local-a', 'remote-uno']);
  fireEvent.click(screen.getByRole('button', { name: 'sort.year' }));
  expect(cards().slice(0, 2)).toEqual(['remote-uno', 'local-a']); // newest publication first
});

describe('native ebook shelf heading', () => {
  function renderState(overrides: Partial<Props>) {
    return render(React.createElement(EpubBookshelf, {
      books: [], remoteBooks: [], l2Code: 'es', l2Name: 'Spanish',
      loading: false, openingId: null, onOpenBook: vi.fn(),
      onRemoveBook: vi.fn(), onRemoveBooks: vi.fn(), onAddBook: vi.fn(), ...overrides,
    }));
  }
  it('omits the heading for populated shelves, even when a filter matches nothing', () => {
    const input = open();
    expect(screen.queryByText('title.epub_reader')).toBeNull();
    expect(screen.getByRole('button', { name: 'sort.title' })).toBeTruthy();
    fireEvent.change(input, { target: { value: 'no result' } });
    expect(screen.getByText('msg.no_results')).toBeTruthy();
    expect(screen.queryByText('title.epub_reader')).toBeNull();
  });
  it('keeps the heading for an empty library or a library empty in this language', () => {
    const empty = renderState({});
    expect(screen.getByText('title.epub_reader')).toBeTruthy();
    expect(screen.getByText('msg.epub_library_empty')).toBeTruthy();
    empty.unmount();
    renderState({ books: [localBooks[2]!] });
    expect(screen.getByText('title.epub_reader')).toBeTruthy();
    expect(screen.getByText('msg.epub_no_books_in_language')).toBeTruthy();
  });
  it('does not treat an online-only item or in-flight import as an empty shelf', () => {
    const onlineOnly = renderState({ remoteBooks: [remoteBooks![0]!] });
    expect(screen.queryByText('title.epub_reader')).toBeNull();
    expect(screen.getByLabelText('placeholder.filter_books_metadata')).toBeTruthy();
    onlineOnly.unmount();
    renderState({ importing: [{ id: 1, fileName: 'pending.epub' }] });
    expect(screen.queryByText('title.epub_reader')).toBeNull();
    expect(screen.getByLabelText('placeholder.filter_books_metadata')).toBeTruthy();
  });
});

describe('native shelf visit thumbnail reuse', () => {
  it('does not look up or show a loading spinner for a resolved cover after scrolling away and back', async () => {
    covers.renderTiles = true;
    const uri = 'file:///cache/cover.jpg';
    let finish!: (value: string) => void;
    vi.mocked(getBookCover).mockImplementation(() => new Promise(resolve => {finish = resolve;}));
    open({owner: 'owner-one', books: [], remoteBooks: [{...remoteBooks![0], coverFileId: 'cover-id'}]});
    expect(vi.mocked(getBookCover)).not.toHaveBeenCalled();
    act(() => covers.show(['remote-uno']));
    expect(screen.getByLabelText('msg.loading')).toBeTruthy();
    await act(async () => finish(uri));
    expect(screen.getByTestId('remote-uno').querySelector('img')?.getAttribute('src')).toBe(uri);
    act(() => covers.show([]));
    expect(screen.getByTestId('remote-uno').querySelector('img')).toBeNull();
    expect(screen.queryByLabelText('msg.loading')).toBeNull();
    act(() => covers.show(['remote-uno']));
    expect(screen.getByTestId('remote-uno').querySelector('img')?.getAttribute('src')).toBe(uri);
    expect(screen.queryByLabelText('msg.loading')).toBeNull();
    expect(getBookCover).toHaveBeenCalledTimes(1);
  });

  it('retains an authorized cover that completes while offscreen', async () => {
    covers.renderTiles = true;
    let finish!: (value: string) => void;
    vi.mocked(getBookCover).mockImplementation(() => new Promise(resolve => {finish = resolve;}));
    open({owner: 'owner-one', books: [], remoteBooks: [{...remoteBooks![0], coverFileId: 'cover-id'}]});
    act(() => covers.show(['remote-uno']));
    act(() => covers.show([]));
    await act(async () => finish('file:///cache/late.jpg'));
    act(() => covers.show(['remote-uno']));
    expect(screen.getByTestId('remote-uno').querySelector('img')?.getAttribute('src')).toBe('file:///cache/late.jpg');
    expect(getBookCover).toHaveBeenCalledTimes(1);
    expect(screen.queryByLabelText('msg.loading')).toBeNull();
  });
});
