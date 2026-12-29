import type { ShelfItem } from './constants';

/** Case-insensitive shelf-name filter, including canonically equivalent
 * Unicode (e.g. macOS decomposed filenames). Use the same visible name
 * regardless of whether the book is stored offline or online only. */
export function bookShelfNameMatches(name: string | null | undefined, query: string): boolean {
  const normalizedQuery = query.trim().normalize('NFC').toLowerCase();
  return !normalizedQuery || (name ?? '').normalize('NFC').toLowerCase().includes(normalizedQuery);
}

export type BookBibliographicInput = {
  fileName?: string | null;
  /** Legacy shelf title is the filename. True title uses bookTitle. */
  title?: string | null;
  bookTitle?: string | null;
  author?: string | null;
  publicationYear?: number | null;
};

export function bookBibliographicDisplay(input: BookBibliographicInput) {
  const fileName = (input.fileName || input.title || '').trim();
  const declaredTitle = input.bookTitle?.trim() ?? '';
  // Some PDF packaging tools leave a cracking credit or an internal numeric ID
  // in /Title. Preserve the raw metadata, but prefer a meaningful filename.
  const implausible = /^(?:crack(?:ed)? by\b|untitled$)/i.test(declaredTitle) ||
    (/^\d{6,}$/.test(declaredTitle) && /\p{L}/u.test(fileName.replace(/\.(?:epub|pdf|fb2|mobi|azw3)$/i, '')));
  const title = ((!implausible && declaredTitle) || fileName.replace(/\.(?:epub|pdf|fb2|mobi|azw3)$/i, ''));
  // A common EPUB creator suffix describes the creator's role, not their
  // name. Strip it only in presentation; preserve the stored source metadata.
  const author = (input.author?.trim() ?? '')
    .replace(/\s*[(（]\s*(?:著|著者|作者)\s*[)）]$/u, '')
    .replace(/\s+(?:著|著者|作者)$/u, '')
    .replace(/(\p{Script=Han}{2})著$/u, '$1')
    .trim();
  const year = input.publicationYear;
  const publicationYear = typeof year === 'number' && Number.isInteger(year) && year > 0 && year <= 9999 ? year : null;
  return { fileName, title, author, publicationYear };
}

export function bookBibliographicByline(input: BookBibliographicInput): string {
  const display = bookBibliographicDisplay(input);
  return [display.author, display.publicationYear?.toString()].filter(Boolean).join(' · ');
}

export function bookBibliographicMatches(input: BookBibliographicInput, query: string): boolean {
  const display = bookBibliographicDisplay(input);
  const terms = query.trim().normalize('NFC').toLowerCase().split(/\s+/).filter(Boolean);
  const values = [display.title, display.author, display.fileName, display.publicationYear?.toString() ?? ''];
  return terms.every(term => values.some(value => bookShelfNameMatches(value, term)));
}

/** Parse a declared book publication date, not an arbitrary file timestamp. */
export function bookPublicationYear(value: string | null | undefined): number | null {
  const match = value?.trim().match(/^(\d{4})(?:$|[-T])/);
  const year = match ? Number(match[1]) : 0;
  return year > 0 && year <= 9999 ? year : null;
}

export function isPdfShelfBook({ format, mime, fileName }: {
  format?: string | null;
  mime?: string | null;
  fileName?: string | null;
}): boolean {
  if (format === 'pdf' || mime === 'application/pdf') return true;
  return !format && !mime && /\.pdf$/i.test(fileName ?? '');
}

/** Only actual positive PDF counts are presented; unknown/EPUB counts are omitted. */
export function pdfShelfPageCount(book: Parameters<typeof isPdfShelfBook>[0] & { pdfPageCount?: number | null }): number | null {
  const count = book.pdfPageCount;
  return isPdfShelfBook(book) && typeof count === 'number' && Number.isInteger(count) && count > 0 && count <= 2147483647 ? count : null;
}

export function bookShelfAvailabilityLine(pageCountLabel: string | null, onlineOnlyLabel: string | null): string {
  return [pageCountLabel, onlineOnlyLabel].filter(Boolean).join(' · ');
}

/** Account membership and metadata come from Flask. Only the local library
 * can tell us which of those books actually have a copy on this device. */
export function ebookShelf<T extends { id: string; fileName: string; language: string | null; coverUrl: string | null; bookTitle?: string | null; author?: string | null; publicationYear?: number | null; pdfPageCount?: number | null }>(
  books: readonly T[],
  items: readonly ShelfItem[],
  accountLoaded: boolean,
  previouslySynced: (id: string) => boolean,
  hashOf: (book: T) => string | undefined = book => book.id,
) {
  const live = new Map(items.filter(row => row.kind === 'ebook').map(row => [row.sha256, row]));
  const local: (T & { coverFileId?: string | null; bookTitle?: string | null; author?: string | null; publicationYear?: number | null; pdfPageCount?: number | null })[] = [];
  const missingCovers: { sha256: string; uri: string }[] = [];
  const seen = new Set<string>();
  for (const book of books) {
    const hash = hashOf(book);
    if (!hash) {
      local.push(book);
      continue;
    }
    if (seen.has(hash)) continue;
    seen.add(hash);
    const row = live.get(hash);
    if (!row) {
      if (!accountLoaded || !previouslySynced(hash)) local.push(book);
      continue;
    }
    live.delete(hash);
    if (accountLoaded && row.coverFileId === null && book.coverUrl) {
      missingCovers.push({ sha256: hash, uri: book.coverUrl });
    }
    local.push({
      ...book,
      coverFileId: row.coverFileId,
      language: row.l2 || null,
      fileName: row.fileName || row.title || book.fileName,
      bookTitle: row.bookTitle || book.bookTitle,
      author: row.author || book.author,
      publicationYear: row.publicationYear ?? book.publicationYear,
      pdfPageCount: row.pdfPageCount ?? book.pdfPageCount,
    });
  }
  return { local, missingCovers, remote: Array.from(live.values()) };
}

export const BOOK_COVER_MAX_BYTES = 128 * 1024;

/** Process sequentially to bound image decoding and memory on a large shelf.
 * Remember attempts across refreshes and allow transient errors to recover. */
export async function syncBookCovers(
  covers: readonly { sha256: string; uri: string }[],
  attempts: Map<string, number>,
  upload: (hash: string, uri: string) => Promise<void>,
  cancelled: () => boolean,
) {
  let count = 0;
  for (const { sha256, uri } of covers) {
    if (cancelled() || count >= 5) return;
    if ((attempts.get(sha256) ?? 0) > Date.now()) continue;
    attempts.set(sha256, Date.now() + 5 * 60_000);
    count++;
    try {
      await upload(sha256, uri);
    } catch {
      // A missing preview must never block the next book or its import.
    }
  }
}

/** Provisional cards never write to the book's reading progress. */
export interface BookImport {
  id: number;
  fileName: string;
  /** Selection timestamp, independent of preparation and upload completion. */
  addedAt?: number;
  localId?: string;
  sha256?: string;
  title?: string;
  coverUrl?: string | null;
  progress?: number;
}

export function importStatus(item: BookImport) {
  if (item.progress === undefined) return item.localId ? 'msg.upload_pending' : 'msg.book_preparing';
  return 'msg.book_uploading';
}

/** Preparation can continue while one transfer runs. Keys belong to selections,
 * since different files (and ZIP members) can have identical names. */
export function createBookImports(publish: (items: BookImport[]) => void) {
  let nextId = 0;
  const cards = new Map<number, BookImport>();
  let tail = Promise.resolve();
  const emit = () => publish([...cards.values()]);
  return {
    begin(fileNames: string[], droppedAt?: number) {
      const handles = fileNames.map((fileName, index) => {
        const id = ++nextId;
        cards.set(id, { id, fileName, ...(droppedAt === undefined ? {} : { addedAt: droppedAt - index }) });
        const update = (patch: Partial<BookImport>) => {
          const item = cards.get(id);
          if (!item) return;
          cards.set(id, { ...item, ...patch });
          emit();
        };
        const finish = () => { if (cards.delete(id)) emit(); };
        return {
          id,
          addedAt: droppedAt === undefined ? undefined : droppedAt - index,
          update,
          finish,
          upload(
            task: (progress: (fraction: number) => void) => Promise<void>,
            rollback?: (error: unknown) => Promise<void>,
          ) {
            const run = tail.then(async () => {
              const progress = (fraction: number) => update({ progress: Math.floor(fraction * 100) });
              progress(0);
              try {
                await task(progress);
              } catch (error) {
                if (!rollback) throw error;
                // Keep the provisional overlay until the local row is gone.
                await rollback(error);
              }
            }).finally(finish);
            // A failed transfer belongs to its caller and cannot stall the queue.
            tail = run.catch(() => {});
            return run;
          },
        };
      });
      emit();
      return handles;
    },
  };
}

/** Only selections without a shelf row need a separate placeholder. */
export function bookShelfRows<T extends { id: string }>(books: T[], imports: BookImport[]) {
  const pending = new Map<string, BookImport>();
  for (const item of imports) {
    const id = item.localId ?? item.sha256;
    if (id) pending.set(id, item);
  }
  const sorted = books.map<{ book: T } | { item: BookImport }>(book => {
    const item = pending.get(book.id);
    if (!item) return { book };
    pending.delete(book.id);
    return { item };
  });
  const preparing = imports.filter(item => {
    const id = item.localId ?? item.sha256;
    return !id || pending.get(id) === item;
  });
  return [...preparing.map(item => ({ item })), ...sorted];
}

export type BookShelfSort = 'recent' | 'title' | 'author' | 'year';
export const BOOK_SHELF_SORT_OPTIONS: BookShelfSort[] = ['recent', 'title', 'author', 'year'];

type SortableBook = BookBibliographicInput & { id: string; addedAt?: number | null; lastReadAt?: number | null };
export type SortedBookShelfRow<T extends SortableBook> = { book: T } | { item: BookImport } | { remote: ShelfItem };

/** A single ordering for local, pending and online-only editions. Upload
 * completion is not an activity event; pending rows inherit selection/read time. */
export function sortedBookShelfRows<T extends SortableBook>(
  books: T[], importing: BookImport[], remote: ShelfItem[], sort: BookShelfSort, locale?: string,
): SortedBookShelfRow<T>[] {
  const byId = new Map(books.map(book => [book.id, book]));
  const rows: SortedBookShelfRow<T>[] = [...bookShelfRows(books, importing), ...remote.map(item => ({ remote: item }))];
  let collator: Intl.Collator;
  try { collator = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' }); }
  catch { collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }); }
  const info = (row: SortedBookShelfRow<T>) => {
    if ('remote' in row) return { ...bookBibliographicDisplay(row.remote), activity: Math.max(row.remote.addedAt ?? 0, row.remote.lastOpenedAt ?? 0) };
    if ('book' in row) return { ...bookBibliographicDisplay(row.book), activity: Math.max(row.book.addedAt ?? 0, row.book.lastReadAt ?? 0) };
    const local = byId.get(row.item.localId ?? row.item.sha256 ?? '');
    return { ...bookBibliographicDisplay(local ?? { fileName: row.item.fileName, bookTitle: row.item.title }), activity: Math.max(row.item.addedAt ?? 0, local?.addedAt ?? 0, local?.lastReadAt ?? 0) };
  };
  const compareText = (a: string, b: string) => !a ? (b ? 1 : 0) : !b ? -1 : collator.compare(a, b);
  return rows.map(row => ({ row, ...info(row) })).sort((a, b) => {
    if (sort === 'recent') return b.activity - a.activity;
    const title = compareText(a.title, b.title);
    if (sort === 'title') return title || b.activity - a.activity;
    if (sort === 'author') return compareText(a.author, b.author) || title || b.activity - a.activity;
    if (a.publicationYear === null || b.publicationYear === null) {
      return (a.publicationYear === null ? 1 : 0) - (b.publicationYear === null ? 1 : 0) || title;
    }
    return b.publicationYear - a.publicationYear || title;
  }).map(({row}) => row);
}

/** Intentionally designed fallback for books with no embedded cover.
 * Derive color from the current display name, not device-specific state. */
const GENERATED_BOOK_PALETTE = [
  { background: '#30485D', foreground: '#F7F0DA', accent: '#AFC4D4' },
  { background: '#633A38', foreground: '#FFF1D9', accent: '#E1BAAC' },
  { background: '#38564A', foreground: '#F5F0D9', accent: '#BDD2B4' },
  { background: '#504364', foreground: '#FBF2E4', accent: '#D5C5E7' },
  { background: '#6B5033', foreground: '#FFF0D5', accent: '#DEC29A' },
  { background: '#344D58', foreground: '#E5F4F0', accent: '#96C6C4' },
  { background: '#5C4452', foreground: '#FFF0E8', accent: '#E4C0D1' },
  { background: '#D9C6A0', foreground: '#353024', accent: '#806E4C' },
] as const;

export function generatedBookCover(displayName: string) {
  const title = displayName.normalize('NFC').trim().replace(/\.(?:epub|pdf|fb2|mobi|azw3)$/i, '');
  let hash = 2166136261;
  for (const char of title.toLowerCase()) {
    hash ^= char.codePointAt(0)!;
    hash = Math.imul(hash, 16777619);
  }
  return { title, ...GENERATED_BOOK_PALETTE[(hash >>> 0) % GENERATED_BOOK_PALETTE.length]! };
}
