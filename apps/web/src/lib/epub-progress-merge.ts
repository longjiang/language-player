/**
 * Applying a cross-device reading position to a local book (SPEC-065
 * § Web implementation).
 *
 * The position travels as a *portable* location (block text hash → chapter href
 * → fraction), which only an EPUB can resolve: the stored book is parsed and
 * the block located. The bookshelf renders only after the merge returns, so
 * that parse is **best-effort and bounded**:
 *
 * - **A record that is not an EPUB is never parsed.** A PDF lives on the same
 *   shelf (`meta.format === 'pdf'`, `%PDF-` bytes, or a `.pdf` name) and its
 *   position is a page number, not a portable location. Handing its bytes to
 *   epubjs was the worst case of this: `book.opened` never settles for non-zip
 *   input, so the merge awaited forever — `refreshBooks()` never resolved, the
 *   reader sat on its loading spinner, and a book imported while a sync row for
 *   a PDF existed did not appear on the shelf until a reload.
 * - **The parse is bounded** by `PROGRESS_RESOLVE_TIMEOUT_MS`, so any other
 *   record that hangs the parser costs that book its remote position, not the
 *   whole shelf.
 *
 * `openBook` applies the same PDF rule before choosing the PDF reader, which is
 * why the predicate lives here and is shared.
 */

import { EpubBook } from '@/lib/epub-book';
import type { BookLocation } from '@/lib/epub-book-types';
import { loadEpub, type StoredEpub } from '@/lib/epub-store';
import { epubLog } from '@/lib/epub-log';
import type { PortableEpubLocation } from '@langplayer/utils';

/**
 * How long one book's parse may take before its remote position is abandoned
 * for this load. Generous enough for a multi-megabyte novel (a 3 MB, 300k-char
 * book parses in a couple of seconds) and short enough that a pathological
 * record cannot hold the shelf.
 */
export const PROGRESS_RESOLVE_TIMEOUT_MS = 8000;

/** True when the stored bytes are a PDF (`%PDF-`), whatever the file name. */
export function isPdfBytes(data: ArrayBuffer): boolean {
  if (data.byteLength < 5) return false;
  return new TextDecoder().decode(new Uint8Array(data.slice(0, 5))) === '%PDF-';
}

/**
 * A stored record that is not an EPUB. A PDF lives on the same shelf, and a
 * shelf download can name a PDF `.epub` (its mime came from the uploader), so
 * the file's own header is checked too.
 */
export function isPdfRecord(stored: StoredEpub): boolean {
  return (
    stored.meta.format === 'pdf' ||
    isPdfBytes(stored.data) ||
    /\.pdf$/i.test(stored.meta.fileName)
  );
}

/** Reject when `promise` has not settled within `ms` (the timer is cleared). */
export function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

/**
 * Resolve a remote portable position against the stored copy of one book.
 *
 * Returns null when there is nothing to adopt (no record, a PDF record, or a
 * position the book cannot locate). Never rejects for a missing/unreadable
 * record — callers keep the local position; a parse that hangs is bounded by
 * the caller with `withTimeout`.
 */
export async function resolveRemoteLocation(
  id: string,
  portable: PortableEpubLocation,
): Promise<BookLocation | null> {
  const stored = await loadEpub(id);
  if (!stored) return null;
  if (isPdfRecord(stored)) {
    // Not an error: a PDF's progress is a page number (SPEC-089), so there is
    // no portable EPUB location to resolve. Parsing it as an EPUB would hang.
    epubLog(`progress sync: ${id.slice(0, 12)} is a PDF — keeping its local page`);
    return null;
  }
  const book = await EpubBook.open(stored.data);
  return book.resolvePortableLocation(portable);
}
