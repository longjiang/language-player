// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const state = vi.hoisted(() => ({
  localBooks: [] as Array<{
    id: string; fileName: string; language: string | null; coverUrl: string | null;
    lastReadAt: number; addedAt: number; readChars: number; totalChars: number;
  }>,
  addBook: vi.fn(),
  removeBook: vi.fn(),
  refreshBooks: vi.fn(),
  syncImportedBook: vi.fn(),
  refreshShelf: vi.fn(),
  shelfItems: [] as Array<Record<string, unknown>>,
}));

vi.mock('next-auth/react', () => ({
  useSession: () => ({ data: { user: { id: 'u1' } }, status: 'authenticated' }),
}));
vi.mock('next/navigation', () => ({
  usePathname: () => '/en/es/dashboard',
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: { href: string; children?: React.ReactNode } & Record<string, unknown>) => (
    <a href={href} {...rest}>{children}</a>
  ),
}));
vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({
    l1: { code: 'en', name: 'English', direction: 'ltr' },
    l2: { code: 'es', name: 'Spanish' },
  }),
}));
vi.mock('@/hooks/use-t', () => ({
  useT: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${JSON.stringify(values)}` : key,
}));
vi.mock('@/hooks/use-epub', () => ({
  useEpub: () => ({
    books: state.localBooks,
    refreshBooks: state.refreshBooks,
    addBook: state.addBook,
    removeBook: state.removeBook,
  }),
}));
vi.mock('@/hooks/use-shelf', () => ({
  useShelf: () => ({
    items: state.shelfItems,
    accountLoaded: true,
    loading: false,
    refresh: state.refreshShelf,
    syncImportedBook: state.syncImportedBook,
  }),
}));
vi.mock('@/lib/shelf-sync', () => ({
  bookCoverUrl: async () => 'blob:cover',
  clearUploadFailed: vi.fn(),
  sha256OfBlob: async (blob: Blob) => `hash-${blob.size}`,
}));
vi.mock('@/lib/logger', () => ({ logwarn: vi.fn() }));

import { BooksWidget } from './books-widget';

const EPUB_FILE = new File([new Uint8Array([1, 2, 3, 4])], 'new-book.epub', {
  type: 'application/epub+zip',
});
// jsdom's File lacks arrayBuffer() in this environment; tests only need the
// bytes path through EpubUpload/the import handler.
Object.defineProperty(EPUB_FILE, 'arrayBuffer', {
  value: async () => new Uint8Array([1, 2, 3, 4]).buffer,
});

beforeEach(() => {
  vi.clearAllMocks();
  state.localBooks = [];
  state.shelfItems = [];
  state.refreshBooks.mockResolvedValue([]);
  state.addBook.mockImplementation(async () => {
    const added = {
      id: 'hash-4',
      fileName: 'new-book.epub',
      language: 'es',
      coverUrl: null,
      lastReadAt: 0,
      addedAt: Date.now(),
      readChars: 0,
      totalChars: 100,
    };
    state.localBooks = [...state.localBooks, added];
    return { id: added.id, title: 'new-book', existing: false };
  });
  state.removeBook.mockImplementation(async (id: string) => {
    state.localBooks = state.localBooks.filter((book) => book.id !== id);
  });
  state.syncImportedBook.mockResolvedValue({ ok: true });
  state.refreshShelf.mockResolvedValue(true);
});

afterEach(cleanup);

describe('BooksWidget (SPEC-146)', () => {
  it('accepts a dropped EPUB through the existing upload flow and shows the new cover', async () => {
    render(<BooksWidget />);
    const dropzone = await screen.findByRole('button', { name: 'msg.drop_epub_here' });
    expect(screen.getByRole('button', { name: 'action.upload' })).toBeTruthy();

    fireEvent.drop(dropzone, {
      dataTransfer: { files: [EPUB_FILE], items: [] },
    });

    await waitFor(() => expect(state.syncImportedBook).toHaveBeenCalledTimes(1));
    expect(state.addBook).toHaveBeenCalledWith(
      expect.any(ArrayBuffer),
      'new-book.epub',
      'es',
    );
    expect(state.syncImportedBook).toHaveBeenCalledWith(expect.objectContaining({
      newImport: true,
      sha256: 'hash-4',
      fileName: 'new-book.epub',
      l2: 'es',
      mime: 'application/epub+zip',
    }));

    await waitFor(() =>
      expect(screen.getByRole('link', { name: 'new-book' }).getAttribute('href')).toBe('/en/es/epub'),
    );
  });

  it('hashes and uploads the same converted EPUB that was added locally', async () => {
    const fb2 = new TextEncoder().encode('<FictionBook><body><section><p>Example.</p></section></body></FictionBook>');
    const source = new File([fb2], 'sample.fb2');
    Object.defineProperty(source, 'arrayBuffer', { value: async () => fb2.buffer });
    render(<BooksWidget />);
    fireEvent.drop(await screen.findByRole('button', { name: 'msg.drop_epub_here' }), {
      dataTransfer: { files: [source], items: [] },
    });
    await waitFor(() => expect(state.syncImportedBook).toHaveBeenCalledTimes(1));
    const [bytes, name] = state.addBook.mock.calls[0]!;
    expect(name).toBe('sample.epub');
    expect([...new Uint8Array(bytes).slice(0, 4)]).toEqual([0x50, 0x4b, 3, 4]);
    expect(state.syncImportedBook).toHaveBeenCalledWith(expect.objectContaining({
      fileName: 'sample.epub', mime: 'application/epub+zip', bytes,
      sha256: 'hash-' + bytes.byteLength,
    }));
  });

  it('reports an upload refusal in the widget, rolls the provisional book back, and stays empty', async () => {
    state.syncImportedBook.mockResolvedValueOnce({ ok: false, error: 'book_limit_reached' });
    render(<BooksWidget />);
    const dropzone = await screen.findByRole('button', { name: 'msg.drop_epub_here' });

    fireEvent.drop(dropzone, {
      dataTransfer: { files: [EPUB_FILE], items: [] },
    });

    await waitFor(() =>
      expect(screen.getByText('msg.sync_shelf_reason_limit')).toBeTruthy(),
    );
    expect(state.removeBook).toHaveBeenCalledWith('hash-4', { localOnly: true });
    expect(screen.queryByRole('link', { name: 'new-book' })).toBeNull();
    // The error is in the widget and the dropzone is still available.
    expect(screen.getByRole('button', { name: 'msg.drop_epub_here' })).toBeTruthy();
  });

  it('reports a failed upload (not swallowed as empty) with the failure message', async () => {
    state.syncImportedBook.mockResolvedValueOnce({ ok: false, error: 'http_500' });
    render(<BooksWidget />);
    const dropzone = await screen.findByRole('button', { name: 'msg.drop_epub_here' });
    fireEvent.drop(dropzone, {
      dataTransfer: { files: [EPUB_FILE], items: [] },
    });
    expect(await screen.findByText('msg.book_upload_failed')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'new-book' })).toBeNull();
  });

  it('badges PDF covers and shows book title captions', async () => {
    state.localBooks = [{
      id: 'local-pdf', fileName: 'Local PDF.pdf', language: 'es', coverUrl: null,
      lastReadAt: 3, addedAt: 3, readChars: 0, totalChars: 0,
    }, {
      id: 'local-epub', fileName: 'Local EPUB.epub', language: 'es', coverUrl: null,
      lastReadAt: 1, addedAt: 1, readChars: 0, totalChars: 0,
    }];
    state.shelfItems = [{
      kind: 'ebook', sha256: 'cloud-pdf', mime: 'application/pdf',
      l2: 'es', title: 'Cloud PDF', addedAt: 2, lastOpenedAt: null,
    }];
    render(<BooksWidget size={{ cols: 2, rows: 2 }} />);
    const local = await screen.findByRole('link', { name: 'Local PDF, PDF' });
    const remote = await screen.findByRole('link', { name: 'Cloud PDF, PDF' });
    const epub = await screen.findByRole('link', { name: 'Local EPUB' });
    expect(local.querySelector('[data-testid="pdf-cover-badge"]')).toBeTruthy();
    expect(remote.querySelector('[data-testid="pdf-cover-badge"]')).toBeTruthy();
    expect(epub.querySelector('[data-testid="pdf-cover-badge"]')).toBeNull();
    expect(screen.getAllByText('Local PDF').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Cloud PDF').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Local EPUB').length).toBeGreaterThan(0);
  });

  it('lists local books newest-first with a reading-progress bar', async () => {
    state.localBooks = [
      {
        id: 'older', fileName: 'Older.epub', language: 'es', coverUrl: null,
        lastReadAt: 1000, addedAt: 1000, readChars: 20, totalChars: 100,
      },
      {
        id: 'newer', fileName: 'Newer.epub', language: 'es', coverUrl: null,
        lastReadAt: 2000, addedAt: 2000, readChars: 60, totalChars: 100,
      },
    ];
    render(<BooksWidget />);
    await waitFor(() => expect(screen.getByRole('link', { name: 'Newer' })).toBeTruthy());
    const newer = screen.getByRole('link', { name: 'Newer' });
    expect(newer.getAttribute('href')).toBe('/en/es/epub');
    for (const name of ['title.books', 'dashboard.open_section:{"title":"title.books"}']) {
      expect(screen.getByRole('link', { name }).getAttribute('href')).toBe('/en/es/epub?view=shelf');
    }
    expect(newer.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('60');
    // The sorted order puts the most recently opened book first.
    const bookLinks = screen.getAllByRole('link').filter((link) => link.getAttribute('aria-label')?.match(/Newer|Older/));
    expect(bookLinks.map((link) => link.getAttribute('aria-label'))).toEqual(['Newer', 'Older']);
  });

  it('keeps recently read local books ahead of newer but unread shelf books, with a bottom progress bar', async () => {
    state.localBooks = [
      {
        id: 'read', fileName: 'Read.epub', language: 'es', coverUrl: null,
        lastReadAt: 5000, addedAt: 1000, readChars: 64, totalChars: 100,
      },
    ];
    state.shelfItems = [
      {
        kind: 'ebook', sha256: 'unread', l2: 'es', title: 'Unread', addedAt: 99999,
        lastOpenedAt: null, coverFileId: null,
      },
    ];
    render(<BooksWidget />);
    const read = await screen.findByRole('link', { name: 'Read' });
    const unread = await screen.findByRole('link', { name: 'Unread' });
    expect(read.compareDocumentPosition(unread) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(read.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('64');
    expect(read.querySelector('[class~="aspect-[2/3]"]')).toBeTruthy();
    expect(unread.querySelector('[role="progressbar"]')).toBeTruthy();
  });
});

it('shows only the canonical title as a two-line dashboard caption', async () => {
  state.shelfItems = [{ kind: 'ebook', sha256: 'bibliographic', l2: 'es', fileName: 'legacy.epub', title: 'legacy', bookTitle: 'True Dashboard Title', author: 'Author Example', publicationYear: 1984, addedAt: 1, coverFileId: null }];
  render(<BooksWidget />);
  const tile = await screen.findByRole('link', { name: 'True Dashboard Title' });
  expect(tile.textContent).not.toContain('Author Example');
  expect(tile.textContent).not.toContain('1984');
  expect(tile.querySelector('[data-testid="dashboard-book-title"]')?.classList.contains('line-clamp-2')).toBe(true);
  const cover = tile.querySelector('[class*="aspect-"]');
  expect(cover?.classList.contains('flex-1')).toBe(false);
  expect(tile.querySelector('[role="progressbar"]')?.parentElement).toBe(cover);
  expect(tile.querySelector('[data-testid="dashboard-book-title"]')?.textContent).toBe('True Dashboard Title');
});

it('uses portrait cover and caption skeletons instead of stretched strip boxes', () => {
  state.refreshBooks.mockImplementationOnce(() => new Promise(() => {}));
  render(<BooksWidget size={{ cols: 2, rows: 2 }} />);
  const placeholders = screen.getAllByTestId('dashboard-book-skeleton');
  expect(placeholders).toHaveLength(10);
  for (const cover of screen.getAllByTestId('dashboard-book-skeleton-cover')) {
    expect(cover.classList.contains('aspect-[2/3]')).toBe(true);
    expect(cover.classList.contains('rounded-md')).toBe(true);
    expect(cover.classList.contains('flex-1')).toBe(false);
    expect(cover.nextElementSibling?.children.length).toBe(2);
  }
});
