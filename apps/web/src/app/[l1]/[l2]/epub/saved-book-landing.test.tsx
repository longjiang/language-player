// @vitest-environment jsdom
import { StrictMode } from 'react';
import { act, fireEvent, render, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import EpubPage from './page';

const fixture = vi.hoisted(() => ({
  intent: { owner: 'fixture', id: 'book', kind: 'pdf', pageHint: 12, context: { textTitle: 'Fixture.pdf', text: 'Quote' } },
  resolve: vi.fn(), download: vi.fn(), open: vi.fn(), shelf: vi.fn(),
  book: null as null | { spine: { href:string }[]; getBlocks: () => Promise<unknown[]> },
  pdf: null as null | { id: string; pageCount: number; pageCountReady: boolean; page: number },
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({}), useSearchParams: () => new URLSearchParams('sourceIntent=fixture') }));
vi.mock('next-auth/react', () => ({ useSession: () => ({ status: 'authenticated' }) }));
vi.mock('@/providers/language-provider', () => ({ useLanguage: () => ({ l1:{code:'en'}, l2:{code:'es'} }) }));
vi.mock('@/providers/settings-provider', () => ({ useSettingsContext: () => ({ tokenizedText:{zoom:1} }) }));
vi.mock('@/providers/reader-chrome-provider', () => ({
  useReaderChrome: () => ({ setImmersed: vi.fn(), registerCloseReader: vi.fn() }), ReaderChromeProvider: () => null,
}));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/hooks/use-reader-overlay', () => ({ useReaderOverlay: () => ({}) }));
vi.mock('@/hooks/use-translation-owner', () => ({ useTranslationOwner: () => 'fixture' }));
vi.mock('@/hooks/use-book-covers', () => ({ useBookCovers: vi.fn() }));
vi.mock('@/components/reader/shelf-first-enable-prompt', () => ({ useFirstEnable: () => ({}) }));
vi.mock('@/components/reader/epub-bookshelf', () => ({ EpubBookshelf: fixture.shelf }));
vi.mock('@/components/reader/epub-reader-panel', () => ({
  EpubReaderPanel: ({highlight, onSourceRender}: {highlight:{blockIndex:number}; onSourceRender?:()=>void}) =>
    <button onClick={() => onSourceRender?.()}>highlight {highlight.blockIndex}</button>,
}));
vi.mock('@/components/reader/pdf-reader-panel', () => ({
  PdfReaderPanel: ({initialPage, onSourceRender}: {initialPage:number; onSourceRender?:()=>void}) =>
    <button onClick={() => onSourceRender?.()}>render {initialPage}</button>,
}));
vi.mock('@/components/layout/header', () => ({ Header: () => null }));
vi.mock('@/lib/saved-source-navigation', () => ({
  sourceOwner: () => 'fixture', consumeSourceIntent: () => fixture.intent, resolveWebInternal: fixture.resolve,
  verifiedQuoteMatches: (text:string) => text === 'Quote' ? [{start:0,end:5}] : [],
  savedSourcePdfPage: () => 12, webBookContext: () => ({}),
}));
vi.mock('@/lib/shelf-sync', () => ({ listShelf: async () => ({items:[{sha256:'book'}]}) }));
vi.mock('@/hooks/use-shelf', () => ({ useShelf: () => ({items:[], makeAvailableOffline:fixture.download}) }));
vi.mock('@/hooks/use-epub', () => ({ useEpub: () => ({
  books:[], toc:[], book: fixture.book, coverTapped: true, openBookId: fixture.book ? 'book' : fixture.pdf?.id ?? null, pdfDoc:fixture.pdf, clearError:vi.fn(), close:vi.fn(),
  refreshBooks:async () => [], openBook:fixture.open,
}) }));
afterEach(() => { fixture.intent.kind='pdf'; fixture.book=null; fixture.pdf=null; vi.clearAllMocks(); });

it.each([false,true])('retains one dialog until the real saved PDF page renders (cloud %s)', async cloudOnly => {
  fixture.resolve.mockResolvedValue({id:'book', kind:'pdf', sha256:'book', cloudOnly});
  fixture.download.mockResolvedValue(true);
  const view=render(<EpubPage />);
  const screen=within(view.container);
  const dialog=screen.getByRole('dialog');
  expect(screen.getByRole('progressbar').hasAttribute('value')).toBe(false);
  await waitFor(() => expect(fixture.open).toHaveBeenCalledTimes(1));
  expect(fixture.download).toHaveBeenCalledTimes(cloudOnly ? 1 : 0);
  fixture.pdf={id:'book',pageCountReady:false,pageCount:1,page:5};
  view.rerender(<EpubPage />);
  expect(screen.queryByText(/render/)).toBeNull();
  fixture.pdf={...fixture.pdf,pageCountReady:true,pageCount:40};
  view.rerender(<EpubPage />);
  expect(screen.getByRole('dialog')).toBe(dialog);
  expect(fixture.shelf).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('render 12'));
  expect(screen.queryByRole('dialog')).toBeNull();
  view.unmount();
});

it('retries in place and ignores a late download after leaving', async () => {
  fixture.resolve.mockResolvedValue({id:'book', kind:'pdf', sha256:'book', cloudOnly:true});
  let finish!: (value:boolean)=>void;
  fixture.download.mockResolvedValueOnce(false).mockImplementationOnce(() => new Promise(resolve => { finish=resolve; }));
  const view=render(<EpubPage />);
  const screen=within(view.container);
  const dialog=screen.getByRole('dialog');
  fireEvent.click(await screen.findByText('action.retry'));
  await waitFor(() => expect(fixture.download).toHaveBeenCalledTimes(2));
  expect(screen.getByRole('dialog')).toBe(dialog);
  view.unmount();
  await act(async () => finish(true));
  expect(fixture.open).not.toHaveBeenCalled();
});

it('keeps the same waiting screen through deferred EPUB search and highlighted page layout', async () => {
  fixture.intent.kind='epub';
  fixture.resolve.mockResolvedValue({id:'book', kind:'epub'});
  const view=render(<EpubPage />);
  const screen=within(view.container);
  const dialog=screen.getByRole('dialog');
  await waitFor(() => expect(fixture.open).toHaveBeenCalledTimes(1));
  let finish!: (blocks:unknown[])=>void;
  fixture.book={spine:[{href:'page'}],getBlocks:() => new Promise(resolve => { finish=resolve; })};
  view.rerender(<EpubPage />);
  expect(screen.getByRole('dialog')).toBe(dialog);
  await act(async () => finish([{kind:'text',text:'First'},{kind:'text',text:'Quote'}]));
  expect(screen.getByRole('dialog')).toBe(dialog);
  fireEvent.click(screen.getByText('highlight 1'));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(fixture.shelf).not.toHaveBeenCalled();
  view.unmount();
});

it('cancels source resolution on Close before any authorized download', async () => {
  let resolve!: (target:unknown)=>void;
  fixture.resolve.mockImplementationOnce(() => new Promise(done => { resolve=done; }));
  const close=vi.spyOn(window,'close').mockImplementation(() => {});
  const view=render(<StrictMode><EpubPage /></StrictMode>);
  try {
    await waitFor(() => expect(fixture.resolve).toHaveBeenCalledTimes(1));
    fireEvent.click(within(view.container).getByRole('button',{name:'action.close'}));
    expect(close).toHaveBeenCalledOnce();
    await act(async () => resolve({id:'book',kind:'pdf',cloudOnly:true,sha256:'book'}));
    expect(fixture.download).not.toHaveBeenCalled();
    expect(fixture.open).not.toHaveBeenCalled();
  } finally {
    close.mockRestore();
    view.unmount();
  }
});
