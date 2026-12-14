import type { ShelfItem } from './constants';

/** Account membership and metadata come from Flask. Only the local library
 * can tell us which of those books actually have a copy on this device. */
export function ebookShelf<T extends { id: string; fileName: string; language: string | null; coverUrl: string | null }>(
  books: readonly T[],
  items: readonly ShelfItem[],
  accountLoaded: boolean,
  previouslySynced: (id: string) => boolean,
  hashOf: (book: T) => string | undefined = book => book.id,
) {
  const live = new Map(items.filter(row => row.kind === 'ebook').map(row => [row.sha256, row]));
  const local: (T & { coverFileId?: string | null })[] = [];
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
      fileName: row.title || book.fileName,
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
