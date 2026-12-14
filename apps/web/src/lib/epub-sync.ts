/**
 * Web side of EPUB progress sync (SPEC-065).
 *
 * Web is online-first, so it uses the `/epub-books` row endpoints directly
 * instead of a durable outbox. Mobile uses the outbox; both write the same rows.
 *
 * What is synced, and why it is shaped this way:
 *
 * - **The position travels as a portable location** (`PortableEpubLocation`), not
 *   as web's native `{ spineIndex, blockIndex, offset }`. Mobile has no spine
 *   index, so the portable shape carries the block text's hash plus the chapter
 *   href and the fraction — the three fallbacks the other device can resolve.
 * - **`progress` is not sent.** The server recomputes it from the character
 *   counts, because web's epubjs model and mobile's block stream disagree about
 *   `totalChars` for the same file.
 * - **Writes are debounced and coalesced per book.** A page turn must not become
 *   a request per pixel of scrolling; the latest position wins, and a flush
 *   happens on `pagehide`/`visibilitychange` so closing the tab does not lose it.
 * - **Everything is best-effort.** A signed-out or offline user keeps the local
 *   shelf exactly as before; sync never blocks reading.
 */

import { PYTHON_API_URL } from '@/lib/api-url';
import { authenticatedFetch } from '@/lib/authenticated-fetch';
import { log } from '@/lib/logger';
import { hashBlockText, type PortableEpubLocation } from '@langplayer/utils';

/** One row as the server stores it. */
export interface EpubBookRow {
  bookId: string;
  l2: string;
  title: string;
  author: string;
  fileName: string;
  fileSize: number;
  location: PortableEpubLocation | Record<string, never>;
  totalChars: number;
  readChars: number;
  progress: number;
  addedAt: number;
  lastReadAt: number;
  updatedAt: number;
}

/** What the client may send (no progress, no server fields). */
export interface EpubBookUpsert {
  bookId: string;
  l2: string;
  title: string;
  author: string;
  fileName: string;
  fileSize: number;
  location: PortableEpubLocation;
  totalChars: number;
  readChars: number;
  lastReadAt: number;
  addedAt: number;
}

const DEBOUNCE_MS = 2000;

/**
 * How long the progress pull may hold up the reader's first frame (SPEC-065).
 *
 * `refreshBooks()` awaits this pull before the bookshelf renders, and a `fetch`
 * has no timeout of its own. A request the server accepts but never answers —
 * Flask busy with another request, a stalled connection, or a token refresh
 * grant that never returns — left the reader on its loading spinner **forever**:
 * nothing rejects, so nothing is logged, `setInitialized` never runs, and the
 * only way out is a page reload. The pull is best-effort by contract (the local
 * library is this device's source of truth), so a stalled pull is a sync miss:
 * after this long the shelf renders from the local positions and the next
 * load/open tries again.
 */
export const PROGRESS_PULL_TIMEOUT_MS = 5000;

/** bookId → the payload waiting to be sent, plus its timer. */
const pending = new Map<string, { payload: EpubBookUpsert; timer: ReturnType<typeof setTimeout> }>();

function isPortableLocation(value: unknown): value is PortableEpubLocation {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<PortableEpubLocation>;
  return candidate.formatVersion === 1 && typeof candidate.blockIndex === 'number';
}

/** Build the portable position from web's native one. */
export function toPortableLocation(input: {
  location: { spineIndex: number; blockIndex: number; offset: number };
  blockText?: string | null;
  chapterHref?: string | null;
  chapterLabel?: string | null;
}): PortableEpubLocation {
  return {
    formatVersion: 1,
    spineIndex: input.location.spineIndex,
    blockIndex: input.location.blockIndex,
    offset: input.location.offset,
    chapterHref: input.chapterHref ?? null,
    chapterLabel: input.chapterLabel ?? null,
    blockTextHash: input.blockText ? hashBlockText(input.blockText) : null,
  };
}

export function portableFromRow(row: EpubBookRow): PortableEpubLocation | null {
  return isPortableLocation(row.location) ? row.location : null;
}

/**
 * The wire payload. `progress` is deliberately absent: the server recomputes it
 * from the character counts, and sending one would invite a client to disagree.
 * Anything else a caller tacks on is dropped here rather than trusted upstream.
 */
function wireBody(payload: EpubBookUpsert): EpubBookUpsert {
  return {
    bookId: payload.bookId,
    l2: payload.l2,
    title: payload.title,
    author: payload.author,
    fileName: payload.fileName,
    fileSize: payload.fileSize,
    location: payload.location,
    totalChars: payload.totalChars,
    readChars: payload.readChars,
    lastReadAt: payload.lastReadAt,
    addedAt: payload.addedAt,
  };
}

async function send(payload: EpubBookUpsert): Promise<void> {
  const res = await authenticatedFetch(`${PYTHON_API_URL}/epub-books`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(wireBody(payload)),
  });
  if (!res.ok) {
    // Non-fatal by design: the local IndexedDB copy is the source of truth for
    // this device and another attempt follows on the next turn or open.
    log('[LP Web] Progress sync: upsert failed', { bookId: payload.bookId.slice(0, 12), status: res.status });
  }
}

/** Queue a progress write; coalesced per book, sent after a short pause. */
export function queueProgress(payload: EpubBookUpsert): void {
  const existing = pending.get(payload.bookId);
  if (existing) clearTimeout(existing.timer);
  const timer = setTimeout(() => {
    pending.delete(payload.bookId);
    void send(payload).catch((err) => {
      log('[LP Web] Progress sync: upsert threw', { err: String(err) });
    });
  }, DEBOUNCE_MS);
  pending.set(payload.bookId, { payload, timer });
}

/** Send everything queued now (page hide, close, explicit flush). */
export async function flushProgress(): Promise<void> {
  const entries = [...pending.values()];
  pending.clear();
  for (const entry of entries) {
    clearTimeout(entry.timer);
    try {
      await send(entry.payload);
    } catch (err) {
      log('[LP Web] Progress sync: flush failed', { err: String(err) });
    }
  }
}

/** All live rows for the user (optionally one language). */
export async function fetchProgress(l2?: string): Promise<EpubBookRow[]> {
  const query = l2 ? `?l2=${encodeURIComponent(l2)}` : '';
  let res: Response;
  try {
    // Bounded on purpose: the reader's first frame waits for this call (see
    // PROGRESS_PULL_TIMEOUT_MS). The signal is forwarded by `authenticatedFetch`
    // to the 401 retry, and to `/auth/refresh`, so the whole grant is covered.
    res = await authenticatedFetch(`${PYTHON_API_URL}/epub-books${query}`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(PROGRESS_PULL_TIMEOUT_MS),
    });
  } catch (err) {
    // Timeout, or a network error: keep the local positions rather than throwing.
    log('[LP Web] Progress sync: pull did not complete — keeping the local positions', {
      l2: l2 ?? 'all',
      err: String(err),
    });
    return [];
  }
  if (!res.ok) {
    log('[LP Web] Progress sync: fetch failed', { status: res.status });
    return [];
  }
  const body = (await res.json().catch(() => ({}))) as { books?: EpubBookRow[] };
  const books = Array.isArray(body.books) ? body.books : [];
  log('[LP Web] Progress sync: fetched', { count: books.length, l2: l2 ?? 'all' });
  return books;
}

export async function deleteProgress(bookId: string): Promise<void> {
  try {
    const res = await authenticatedFetch(
      `${PYTHON_API_URL}/epub-books/${encodeURIComponent(bookId)}`,
      { method: 'DELETE' },
    );
    if (!res.ok) {
      log('[LP Web] Progress sync: delete failed', { bookId: bookId.slice(0, 12), status: res.status });
    }
  } catch (err) {
    log('[LP Web] Progress sync: delete threw', { err: String(err) });
  }
}

/**
 * Flush on tab hide/close so the last few pages are not lost to the debounce.
 * Registered once, idempotently, from the reader mount.
 */
let unloadHooked = false;
export function installProgressFlushHooks(): void {
  if (unloadHooked || typeof window === 'undefined') return;
  unloadHooked = true;
  const flush = () => {
    void flushProgress();
  };
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
  });
}
