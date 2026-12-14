import type { ShelfItem } from '@langplayer/shared';
import type { EpubSummary } from './epub-store';

/** Account membership and metadata come from Flask. Only the local library
 * can tell us which of those books actually have a copy on this device. */
export function ebookShelf(
  books: EpubSummary[],
  items: ShelfItem[],
  accountLoaded: boolean,
  previouslySynced: (id: string) => boolean,
) {
  const live = new Map(items.filter(row => row.kind === 'ebook').map(row => [row.sha256, row]));
  const local: EpubSummary[] = [];
  for (const book of books) {
    const row = live.get(book.id);
    if (!row) {
      if (!accountLoaded || !previouslySynced(book.id)) local.push(book);
      continue;
    }
    live.delete(book.id);
    local.push({
      ...book,
      language: row.l2 || null,
      fileName: row.title || book.fileName,
    });
  }
  return { local, remote: Array.from(live.values()) };
}
