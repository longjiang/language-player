import type { BookImport, ShelfItem } from '@langplayer/shared';

export interface BookImportCapacity {
  count: number;
  limit: number;
  pending: number;
  remaining: number;
}

/** Mirror the server's per-kind, exact-language count. An unknown hash is a
 * potential new ebook; known duplicates and already-landed transfers do not
 * reserve twice. This is only a preflight, never a server quota guarantee. */
export function bookImportCapacity(
  shelf: { accountLoaded: boolean; limit: number; items: readonly ShelfItem[] },
  l2: string,
  imports: readonly BookImport[],
): BookImportCapacity | null {
  if (!shelf.accountLoaded || !Number.isSafeInteger(shelf.limit) || shelf.limit <= 0) return null;
  const known = new Set(shelf.items.filter(item => item.kind === 'ebook' && item.l2 === l2).map(item => item.sha256));
  const count = known.size;
  let pending = 0;
  for (const item of imports) {
    const identity = item.sha256 ?? item.localId;
    if (identity && known.has(identity)) continue;
    if (identity) known.add(identity);
    pending++;
  }
  return { count, limit: shelf.limit, pending, remaining: Math.max(0, shelf.limit - count - pending) };
}
