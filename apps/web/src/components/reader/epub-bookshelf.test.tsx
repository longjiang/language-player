// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { EpubBookshelf } from './epub-bookshelf';
import { bookCoverUrl } from '@/lib/shelf-sync';
import type { EpubSummary } from '@/lib/epub-store';
import type { ShelfItem } from '@langplayer/shared';

vi.mock('next-auth/react', () => ({ useSession: () => ({ status: 'authenticated', data: { user: { id: 'fixture-owner' } } }) }));
vi.mock('@/lib/shelf-sync', () => ({ bookCoverUrl: vi.fn(async () => '/preview.jpg') }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string, values?: { count?: number; limit?: number }) => key === 'msg.epub_shelf_quota_count' ? `${values?.count} / ${values?.limit}` : key === 'msg.pdf_page_count' ? `${values?.count} pages` : key }));
vi.mock('next-intl', () => ({ useLocale: () => 'en' }));
vi.mock('@/lib/language-data', () => ({
  displayLanguageName: () => 'Français',
}));
// The upload tile pulls in the file picker and the EPUB parser; neither is
// relevant to what this test pins.
vi.mock('@/components/reader/epub-upload', () => ({
  EpubUpload: () => null,
}));

function localBook(overrides: Partial<EpubSummary> = {}): EpubSummary {
  return {
    id: 'a'.repeat(64),
    fileName: 'local-book.epub',
    fileSize: 1024,
    format: 'epub',
    language: 'fr',
    coverUrl: null,
    lastLocation: null,
    locationFormatVersion: 1,
    lastChapterHref: null,
    lastChapterTitle: null,
    lastAnchor: null,
    lastAnchorOffset: 0,
    totalChars: 0,
    readChars: 0,
    lastReadAt: 1,
    addedAt: 1,
    ...overrides,
  };
}

function shelfItem(overrides: Partial<ShelfItem> = {}): ShelfItem {
  return {
    kind: 'ebook',
    sha256: 'b'.repeat(64),
    fileId: 'b'.repeat(64),
    l2: 'fr',
    title: 'online-only-book',
    author: '',
    ocrMarkdown: null,
    byteSize: 2048,
    mime: 'application/epub+zip',
    addedAt: 1,
    lastOpenedAt: null,
    updatedAt: 1,
    ...overrides,
  };
}

function renderShelf(props: Partial<React.ComponentProps<typeof EpubBookshelf>> = {}) {
  return render(
    <EpubBookshelf
      books={[]}
      l2Code="fr"
      onOpenBook={() => {}}
      onRemoveBook={() => {}}
      onRemoveBooks={() => {}}
      onFilesProcessed={() => {}}
      openingId={null}
      isOffline={() => false}
      {...props}
    />,
  );
}

describe('EpubBookshelf — online-only items', () => {
  /**
   * The regression: making a book online-only removes its local copy, and the
   * shelf used to fall through to "no books yet" because only local books
   * counted as shelf contents. The book must stay listed as a cloud card.
   */
  it('lists an online-only book even when no local books remain', () => {
    renderShelf({ books: [], remoteBooks: [shelfItem()] });

    expect(screen.getAllByText('online-only-book').length).toBeGreaterThan(0);
    expect(screen.getByText('msg.online_only')).toBeTruthy();
    // The empty-library copy must not appear: the shelf is not empty.
    expect(screen.queryByText('msg.epub_library_empty')).toBeNull();
  });

  it('badges local and online-only PDFs but not EPUB covers', () => {
    const pdf = localBook({ fileName: 'local.pdf', format: 'pdf' });
    const epub = localBook({ id: 'c'.repeat(64), fileName: 'local.epub' });
    const remote = shelfItem({ mime: 'application/pdf' });
    const { container } = renderShelf({ books: [pdf, epub], remoteBooks: [remote] });
    const badges = [...container.querySelectorAll('[data-testid="pdf-cover-badge"]')];
    expect(badges).toHaveLength(2);
    expect(badges.every(badge => badge.classList.contains('top-1') && badge.classList.contains('right-1'))).toBe(true);
  });

  it('shows actual PDF counts and combines cloud availability on one line', () => {
    renderShelf({
      books: [
        localBook({ format: 'pdf', fileName: 'a.pdf', pdfPageCount: 40 }),
        localBook({ id: 'c'.repeat(64), fileName: 'b.epub', pdfPageCount: 99 }),
      ],
      remoteBooks: [shelfItem({ mime: 'application/pdf', pdfPageCount: 120 })],
    });
    expect(screen.getByTestId('book-page-count').textContent).toBe('40 pages');
    expect(screen.getByTestId('book-availability-line').textContent).toBe('120 pages · msg.online_only');
    expect(screen.queryByText('99 pages')).toBeNull();
  });

  it('still shows the empty state when there is nothing at all', () => {
    renderShelf({ books: [], remoteBooks: [] });
    expect(screen.getByText('msg.epub_library_empty')).toBeTruthy();
  });

  it('shows only the online-only books of the current language', () => {
    renderShelf({
      remoteBooks: [
        shelfItem({ sha256: 'c'.repeat(64), title: 'french-cloud-book', l2: 'fr' }),
        shelfItem({ sha256: 'd'.repeat(64), title: 'japanese-cloud-book', l2: 'ja' }),
      ],
    });

    expect(screen.getAllByText('french-cloud-book').length).toBeGreaterThan(0);
    expect(screen.queryByText('japanese-cloud-book')).toBeNull();
  });

  it('renders local and online-only books side by side', () => {
    renderShelf({ books: [localBook()], remoteBooks: [shelfItem()] });
    expect(screen.getAllByText('local-book').length).toBeGreaterThan(0);
    expect(screen.getAllByText('online-only-book').length).toBeGreaterThan(0);
  });
});

describe('EpubBookshelf — empty-only heading and compact cloud quota', () => {
  it('retains the populated filter and sort controls plus the loaded quota, but no redundant title', () => {
    renderShelf({ books: [localBook()], cloudCapacity: { count: 12, limit: 200 } });
    expect(screen.queryByRole('heading', { name: 'title.epub_reader' })).toBeNull();
    const filter = screen.getByLabelText('placeholder.filter_books_metadata');
    expect(screen.getByRole('combobox')).toBeTruthy();
    expect(screen.getByTestId('ebook-cloud-quota').textContent).toBe('12 / 200');
    fireEvent.change(filter, { target: { value: 'no such book' } });
    expect(screen.getByText('msg.no_results')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'title.epub_reader' })).toBeNull();
    expect(screen.getByTestId('ebook-cloud-quota').textContent).toBe('12 / 200');
  });

  it('keeps the heading and quota only when this language has no actual shelf content', () => {
    renderShelf({ books: [localBook({ language: 'ja' })], remoteBooks: [shelfItem({ l2: 'ja' })], cloudCapacity: { count: 0, limit: 200 } });
    const title = screen.getByRole('heading', { name: 'title.epub_reader' });
    expect(screen.queryByLabelText('placeholder.filter_books_metadata')).toBeNull();
    expect(title.parentElement?.contains(screen.getByTestId('ebook-cloud-quota'))).toBe(true);
    expect(screen.getByTestId('ebook-cloud-quota').textContent).toBe('0 / 200');
  });

  it('does not bring back the heading on an online-only device or while imports prepare', () => {
    const onlineOnly = renderShelf({ remoteBooks: [shelfItem()] });
    expect(screen.queryByRole('heading', { name: 'title.epub_reader' })).toBeNull();
    expect(screen.queryByTestId('ebook-cloud-quota')).toBeNull();
    onlineOnly.unmount();
    renderShelf({ importing: [{ id: 1, fileName: 'pending.epub' }] });
    expect(screen.queryByRole('heading', { name: 'title.epub_reader' })).toBeNull();
    expect(screen.getByLabelText('placeholder.filter_books_metadata')).toBeTruthy();
  });
});

describe('EpubBookshelf — remote item actions', () => {
  it('removes a downloaded book through the same account action', async () => {
    const book = localBook();
    const onRemoveRemote = vi.fn();
    renderShelf({ books: [book], isOnShelf: () => true, isOffline: () => true, onRemoveRemote });
    fireEvent.click(screen.getByLabelText('action.more'));
    fireEvent.click(await screen.findByText('action.remove'));
    expect(onRemoveRemote).toHaveBeenCalledWith(expect.objectContaining({ sha256: book.id }));
  });

  it('removes an online-only item through the shelf, not the local delete path', async () => {
    // The regression: the remote card's Remove called the local delete with the
    // sha256, which finds no local record, so the row survived and the card
    // reappeared. The shelf delete is the only path that removes it everywhere.
    const onRemoveRemote = vi.fn();
    const onRemoveBook = vi.fn();
    const item = shelfItem();

    renderShelf({
      books: [],
      remoteBooks: [item],
      onRemoveRemote,
      onRemoveBook,
    });

    // Open the card's action menu ("action.more" is the trigger's label).
    fireEvent.click(screen.getByLabelText('action.more'));
    fireEvent.click(await screen.findByText('action.remove'));

    expect(onRemoveRemote).toHaveBeenCalledWith(item);
    expect(onRemoveBook).not.toHaveBeenCalled();
  });
});

describe('EpubBookshelf — kind separation', () => {
  /**
   * The reported bug: the caller passes the whole account shelf, so image rows
   * arrived here too and rendered as book cards with cloud icons.
   */
  it('never shows a shelf image as a book card', () => {
    renderShelf({
      books: [],
      remoteBooks: [
        shelfItem({ sha256: 'e'.repeat(64), title: 'a book', kind: 'ebook' }),
        shelfItem({ sha256: 'f'.repeat(64), title: 'a museum photo', kind: 'image' }),
      ],
    });

    expect(screen.getAllByText('a book').length).toBeGreaterThan(0);
    expect(screen.queryByText('a museum photo')).toBeNull();
  });

  it('treats a shelf holding only images as empty for this reader', () => {
    renderShelf({
      books: [],
      remoteBooks: [shelfItem({ title: 'a museum photo', kind: 'image' })],
    });
    expect(screen.getByText('msg.epub_library_empty')).toBeTruthy();
  });
});

describe('EpubBookshelf — upload failed (SPEC-130 § States)', () => {
  const failing = () => ({ error: 'msg.sync_failed', at: Date.now() });

  it('says the upload stopped and offers a retry, instead of looking synced', () => {
    const book = localBook();
    const onRetryUpload = vi.fn();
    renderShelf({
      books: [book],
      uploadFailed: (sha) => (sha === book.id ? failing() : null),
      onRetryUpload,
    });

    // The status line (not just the tooltip) names the state.
    expect(screen.getAllByText('msg.sync_failed').length).toBeGreaterThan(0);

    // Exact: the card itself is a role="button" whose accessible name includes
    // the status line, so a substring match would also find the card.
    fireEvent.click(screen.getByRole('button', { name: 'msg.sync_failed action.retry' }));
    expect(onRetryUpload).toHaveBeenCalledWith(book.id);
  });

  it('shows "Syncing…" and disables the retry while the upload runs', () => {
    const book = localBook();
    renderShelf({
      books: [book],
      uploadFailed: (sha) => (sha === book.id ? failing() : null),
      retryingUploads: new Set([book.id]),
      onRetryUpload: () => {},
    });

    const button = screen.getByRole('button', { name: 'msg.syncing' });
    expect(button.hasAttribute('disabled')).toBe(true);
    expect(screen.getAllByText('msg.syncing').length).toBeGreaterThan(0);
  });

  it('does not badge a book whose upload is fine', () => {
    renderShelf({ books: [localBook()], uploadFailed: () => null });
    expect(screen.queryByText('msg.sync_failed')).toBeNull();
    expect(screen.queryByRole('button', { name: 'msg.sync_failed action.retry' })).toBeNull();
  });

  it('never badges a book whose record cannot be read (that is a different state)', () => {
    const book = localBook({ unavailable: 'unreadable' });
    renderShelf({
      books: [book],
      uploadFailed: () => failing(),
      onRetryUpload: () => {},
    });
    expect(screen.queryByText('msg.sync_failed')).toBeNull();
  });
});

it('shows the JPEG preview while keeping the book online-only', async () => {
  renderShelf({ remoteBooks: [shelfItem({ coverFileId: 'private-cover' })] });
  const preview = await screen.findByAltText('');
  expect(preview.getAttribute('src')).toBe('/preview.jpg');
  expect(screen.getByText('msg.online_only')).toBeTruthy();
  fireEvent.error(preview);
  expect(screen.queryByAltText('')).toBeNull();
  expect(screen.getByText('msg.online_only')).toBeTruthy();
});

it('reuses a loaded online-only cover when returning to the bookshelf', async () => {
  vi.mocked(bookCoverUrl).mockClear();
  const item = shelfItem({ coverFileId: 'return-to-shelf-cover' });
  const first = renderShelf({ remoteBooks: [item] });
  expect((await screen.findByAltText('')).getAttribute('src')).toBe('/preview.jpg');
  first.unmount();
  renderShelf({ remoteBooks: [item] });
  // A warmed cover is available on the first render rather than briefly
  // reverting to a cloud icon, and there is no new signed URL request.
  expect(screen.getByAltText('').getAttribute('src')).toBe('/preview.jpg');
  expect(bookCoverUrl).toHaveBeenCalledTimes(1);
});

it('eagerly resolves all 50 covers in the selected language without scrolling', async () => {
  vi.mocked(bookCoverUrl).mockClear();
  const items = Array.from({ length: 50 }, (_, i) => shelfItem({
    sha256: `eager-${i}`,
    fileId: `eager-${i}`,
    coverFileId: `eager-cover-${i}`,
    title: `Eager book ${i}`,
  }));
  const other = shelfItem({ sha256: 'other-language', fileId: 'other-language', coverFileId: 'other-cover', l2: 'es' });
  // A viewport observer which never reports intersection must not prevent
  // any books on the per-language shelf from receiving their cover URLs.
  vi.stubGlobal('IntersectionObserver', class {
    observe() {}
    disconnect() {}
    unobserve() {}
  });
  try {
    renderShelf({ remoteBooks: [...items, other] });
    await waitFor(() => expect(screen.getAllByAltText('')).toHaveLength(50));
    expect(bookCoverUrl).toHaveBeenCalledTimes(50);
    expect(bookCoverUrl).not.toHaveBeenCalledWith('other-cover');
    expect(screen.getAllByAltText('').every(img => img.getAttribute('loading') === 'eager')).toBe(true);
  } finally { vi.unstubAllGlobals(); }
});

describe('provisional book cards', () => {
  it('shows selections on an empty shelf before any bytes have been read', () => {
    renderShelf({ importing: [{ id: 1, fileName: 'First.pdf' }, { id: 2, fileName: 'Second.epub' }] });
    expect(screen.getAllByRole('progressbar')).toHaveLength(2);
    expect(screen.getAllByText('msg.book_preparing')).toHaveLength(2);
    expect(screen.queryByText('msg.epub_library_empty')).toBeNull();
  });

  it('opens preparing and locally prepared cards without waiting for cloud sync', () => {
    const open = vi.fn();
    const first = { id: 1, fileName: 'First.epub', addedAt: 20 };
    const pending = { id: 2, fileName: 'Second.epub', addedAt: 19, localId: 'second' };
    renderShelf({ importing: [first, pending], onOpenImport: open });
    fireEvent.click(screen.getByRole('button', { name: 'First' }));
    fireEvent.keyDown(screen.getByRole('button', { name: 'Second' }), { key: 'Enter' });
    expect(open.mock.calls).toEqual([[first], [pending]]);
  });

  it('preserves the dropped-card positions through local preparation and upload completion', () => {
    const first = { id: 1, fileName: 'First.epub', addedAt: 30, localId: 'first' };
    const second = { id: 2, fileName: 'Second.epub', addedAt: 29, localId: 'second' };
    const third = { id: 3, fileName: 'Third.epub', addedAt: 28 };
    const firstBook = localBook({ id: 'first', fileName: 'First.epub', lastReadAt: 0, addedAt: 30 });
    const secondBook = localBook({ id: 'second', fileName: 'Second.epub', lastReadAt: 0, addedAt: 29 });
    const assertOrder = () => {
      const cards = screen.getAllByRole('button').filter(el => ['First', 'Second', 'Third', 'First.epub', 'Second.epub'].includes(el.getAttribute('aria-label') ?? el.getAttribute('title') ?? ''));
      expect(cards.map(el => (el.getAttribute('aria-label') ?? el.getAttribute('title'))?.replace(/\.epub$/, ''))).toEqual(['First', 'Second', 'Third']);
    };
    const open = vi.fn();
    const props = { books: [secondBook, firstBook], l2Code: 'fr', onOpenBook: open, onOpenImport: open, onRemoveBook: vi.fn(), onRemoveBooks: vi.fn(), onFilesProcessed: vi.fn(), openingId: null };
    const { rerender } = render(<EpubBookshelf {...props} importing={[first, second, third]} />);
    assertOrder();
    rerender(<EpubBookshelf {...props} importing={[second, third]} />);
    assertOrder();
    rerender(<EpubBookshelf {...props} importing={[third]} />);
    assertOrder();
  });

  it('uses the saved cover but suppresses the normal card and its reading progress until completion', () => {
    const book = localBook({ totalChars: 100, readChars: 35, coverUrl: 'cover.jpg' });
    const card = { id: 1, fileName: book.fileName, localId: book.id, title: 'Book A' };
    const view = renderShelf({ books: [book], importing: [card] });
    expect(screen.getByText('msg.upload_pending')).toBeTruthy();
    expect(view.container.querySelectorAll('img[src="cover.jpg"]')).toHaveLength(1);
    expect(screen.queryByText('msg.epub_progress')).toBeNull();
    view.unmount();
    const uploading = renderShelf({ books: [book], importing: [{ ...card, progress: 48 }] });
    expect(screen.getByRole('progressbar', { name: 'Book A' }).getAttribute('aria-valuenow')).toBe('48');
    uploading.unmount();
    renderShelf({ books: [book], isOffline: () => true });
    expect(screen.getByText('msg.epub_progress')).toBeTruthy();
    expect(screen.queryByRole('progressbar')).toBeNull();
  });
});

describe('EpubBookshelf — name filter across local and online-only books', () => {
  it('finds remote-only results, hides unrelated remote/local cards, and restores both when cleared', () => {
    renderShelf({
      books: [
        localBook({ fileName: '2009 Villalpando - La independencia de Me\u0301xico.pdf', format: 'pdf' }),
        localBook({ id: 'c'.repeat(64), fileName: 'Local Diego biography.epub' }),
      ],
      remoteBooks: [
        shelfItem({ title: '1991 Winter - Diego', mime: 'application/pdf' }),
        shelfItem({ sha256: 'e'.repeat(64), title: 'Remote México history' }),
      ],
    });
    const input = screen.getByRole('textbox', { name: 'placeholder.filter_books_metadata' });
    fireEvent.change(input, { target: { value: ' WINTER ' } });
    expect(screen.getAllByText('1991 Winter - Diego').length).toBeGreaterThan(0);
    expect(screen.queryByText('msg.no_results')).toBeNull();
    expect(screen.queryByText('Local Diego biography')).toBeNull();
    expect(screen.queryByText('Remote México history')).toBeNull();
    fireEvent.change(input, { target: { value: 'villalpando' } });
    expect(screen.getAllByText('2009 Villalpando - La independencia de Me\u0301xico').length).toBeGreaterThan(0);
    expect(screen.queryByText('1991 Winter - Diego')).toBeNull();
    expect(screen.queryByText('Remote México history')).toBeNull();
    fireEvent.change(input, { target: { value: 'MÉXICO' } });
    expect(screen.getAllByText('2009 Villalpando - La independencia de Me\u0301xico').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Remote México history').length).toBeGreaterThan(0);
    fireEvent.change(input, { target: { value: 'missing' } });
    expect(screen.getByText('msg.no_results')).toBeTruthy();
    expect(screen.queryByText('msg.epub_library_empty')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'action.clear' }));
    expect((input as HTMLInputElement).value).toBe('');
    expect(screen.queryByText('msg.no_results')).toBeNull();
    expect(screen.getAllByText('1991 Winter - Diego').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Local Diego biography').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Remote México history').length).toBeGreaterThan(0);
    expect(screen.getAllByText('2009 Villalpando - La independencia de Me\u0301xico').length).toBeGreaterThan(0);
  });

  it('keeps in-progress imports visible while filtering normal local and remote cards', () => {
    renderShelf({
      books: [localBook({ fileName: 'Broken.epub', unavailable: 'unreadable' })],
      importing: [{ id: 1, fileName: 'Importing.pdf', progress: 48 }],
      remoteBooks: [shelfItem({ title: 'Other online book' })],
    });
    const input = screen.getByRole('textbox', { name: 'placeholder.filter_books_metadata' });
    fireEvent.change(input, { target: { value: 'missing' } });
    expect(screen.queryByText('Other online book')).toBeNull();
    expect(screen.queryByText('Broken')).toBeNull();
    expect(screen.queryByText('msg.no_results')).toBeNull();
    expect(screen.getByRole('progressbar', { name: 'Importing' })).toBeTruthy();
    fireEvent.change(input, { target: { value: 'Broken' } });
    expect(screen.getByText('Broken')).toBeTruthy();
    expect(screen.getByRole('progressbar', { name: 'Importing' })).toBeTruthy();
    expect(screen.getByText('action.remove')).toBeTruthy();
  });
});

it('distinguishes an intentional title cover from a missing or failed real thumbnail', async () => {
  const textOnly = shelfItem({ sha256: 'text-only', title: 'Text only', coverFileId: null });
  const actual = shelfItem({ sha256: 'real-cover', title: 'Real cover', coverFileId: 'real-cover-file' });
  renderShelf({ remoteBooks: [textOnly, actual] });
  expect(screen.getByTestId('generated-book-cover').textContent).toBe('Text only');
  const image = await screen.findByAltText('');
  fireEvent.error(image);
  expect(screen.getByLabelText('msg.failed_to_load_images')).toBeTruthy();
  expect(screen.getAllByTestId('generated-book-cover')).toHaveLength(1);
});

it('uses embedded title, separate author/year and searches all bibliographic fields and filename', () => {
  const item = shelfItem({ title: 'old filename.epub', fileName: 'original filename.epub', bookTitle: 'A True Title', author: 'A Real Author', publicationYear: 1998 });
  renderShelf({ remoteBooks: [item, shelfItem({ sha256: 'other-meta', title: 'Other book' })] });
  expect(screen.getAllByText('A True Title').length).toBeGreaterThan(0);
  expect(screen.getByTestId('book-byline').textContent).toBe('A Real Author · 1998');
  const input = screen.getByRole('textbox', { name: 'placeholder.filter_books_metadata' });
  for (const value of ['True Title', 'Real Author', '1998', 'original filename', 'Author 1998']) {
    fireEvent.change(input, { target: { value } });
    expect(screen.getAllByText('A True Title').length).toBeGreaterThan(0);
    expect(screen.queryByText('Other book')).toBeNull();
  }
});


it('sorts the whole shelf, including filename fallbacks and remote activity', () => {
  renderShelf({
    books: [localBook({ fileName: 'Banana.epub', author: 'Zed', publicationYear: 1980, addedAt: 10 }), localBook({ id: 'c'.repeat(64), fileName: 'Apple.epub', addedAt: 2 })],
    remoteBooks: [shelfItem({ title: 'legacy.epub', bookTitle: 'Carrot', author: 'Ada', publicationYear: 2020, lastOpenedAt: 20 })],
  });
  const select = screen.getByRole('combobox');
  const order = () => ['Apple', 'Banana', 'Carrot'].sort((a, b) => {
    const left = screen.getAllByText(a)[0]!.closest('[role="button"]')!;
    const right = screen.getAllByText(b)[0]!.closest('[role="button"]')!;
    return left.compareDocumentPosition(right) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
  });
  expect(select).toHaveProperty('value', 'recent');
  expect(order()).toEqual(['Carrot', 'Banana', 'Apple']);
  fireEvent.change(select, { target: { value: 'title' } });
  expect(order()).toEqual(['Apple', 'Banana', 'Carrot']);
  fireEvent.change(select, { target: { value: 'author' } });
  expect(order()).toEqual(['Carrot', 'Banana', 'Apple']);
  fireEvent.change(select, { target: { value: 'year' } });
  expect(order()).toEqual(['Carrot', 'Banana', 'Apple']);
});
