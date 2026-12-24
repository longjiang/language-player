import { bookShelfRows, type BookImport } from '@langplayer/shared';

export type BookRecency = { addedAt?: number | null; lastReadAt?: number | null };

/** The user can move a book to the front by reading it, but cloud delivery
 * and cover processing are not reading events. */
export function bookRecency(book: BookRecency): number {
  return Math.max(book.addedAt ?? 0, book.lastReadAt ?? 0);
}

export function sortBooksByRecency<T extends BookRecency>(a: T, b: T): number {
  return bookRecency(b) - bookRecency(a);
}

/** Preserve the provisional slot through cover/metadata and upload updates.
 * A selected timestamp is also persisted on the local record, so finishing
 * an upload cannot reorder an otherwise untouched book. */
export function bookShelfRowsByRecency<T extends BookRecency & { id: string }>(books: T[], importing: BookImport[]) {
  const byId = new Map(books.map(book => [book.id, book]));
  const time = (row: { book: T } | { item: BookImport }) => {
    if ('book' in row) return bookRecency(row.book);
    const book = byId.get(row.item.localId ?? row.item.sha256 ?? '');
    return Math.max(row.item.addedAt ?? 0, book ? bookRecency(book) : 0);
  };
  return bookShelfRows(books, importing).sort((a, b) => time(b) - time(a));
}
