/**
 * Multi-book EPUB storage (SPEC-049 §9.2/9.3).
 *
 * Every imported book gets a stable handle in AsyncStorage (metadata only)
 * plus its EPUB file + extracted cover in `documentDirectory/epub_library/`.
 * Reading progress (lastLocation, readChars/totalChars) is persisted per book
 * so the bookshelf can show progress and resume without reopening the zip.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import type { BookLocation } from '@/lib/epub-book';
import type { PortableEpubLocation } from '@langplayer/utils';
import { log, logerr } from '@/lib/logger';

/**
 * Storage failures go to the error channel, not the verbose one: they present
 * as "my library is empty" / "this book vanished" and are only diagnosable with
 * a stack trace, so they must print at the default log level (1 in Release).
 */
function epubStoreErr(message: string, ...args: unknown[]): void {
  logerr(`📚 EPUB storage: ${message}`, ...args); // non-info-level: caught storage exception — stack trace needed
}

export interface EpubMeta {
  /** Stable id derived from the file name (re-import updates the handle). */
  id: string;
  /** Cross-device book key: the SHA-256 hex digest of the stored EPUB bytes
   *  (SPEC-065 § Book Identity, SPEC-130 D1). This is what sync rows are keyed
   *  by and what web's IndexedDB id already is. Absent on books imported before
   *  the SHA-256 migration, and on books whose file can no longer be read —
   *  such a book keeps its local progress but is not synced. */
  bookId?: string;
  /** Local-only content digest used to dedupe imports (`md5-…`, the value that
   *  used to live in `bookId`). Never synced; kept so pre-migration dedupe
   *  keeps working. */
  contentDigest?: string;
  fileName: string;
  fileSize: number;
  /** Book container format. PDFs live on the same shelf with their first page
   *  as the cover; legacy entries default to 'epub'. (SPEC-089 / ADR-0061 — web
   *  has carried this field since the PDF reader shipped.) */
  format?: 'epub' | 'pdf';
  /** Last PDF page read (1-based). A PDF has no block stream, so the page is
   *  its resume point (SPEC-089 § Reading position). */
  pdfPage?: number;
  /** L2 the book was uploaded under (normalized primary subtag), or null
   *  for legacy books imported before per-L2 tagging. */
  language: string | null;
  /** Persisted file:// URI of the extracted cover (bookshelf thumbnails). */
  coverUrl: string | null;
  title: string;
  author: string;
  bookTitle?: string | null;
  publicationYear?: number | null;
  /** Actual number of PDF source pages, not reading progress. */
  pdfPageCount?: number | null;
  /** Last reading position in the whole-book block stream. */
  lastLocation: BookLocation | null;
  /** Last reading position in the portable (web/mobile-neutral) shape. Kept
   *  alongside `lastLocation` so a resume survives a parser difference on the
   *  other device (SPEC-065 § Portable location). */
  syncLocation?: PortableEpubLocation | null;
  /** LWW clock for the server row (SPEC-065 § Local metadata): bumped on every
   *  local mutation — import, progress save, delete. */
  syncUpdatedAt?: number;
  /** Total plain-text characters in the book. */
  totalChars: number;
  /** Characters read so far (prefix of blocks + offset). */
  readChars: number;
  /** Unix ms of the last time the book was opened/read. */
  lastReadAt: number;
  /** Unix ms when the book was first added. */
  addedAt: number;
}

/** Bookshelf view — metadata only. */
export interface EpubSummary extends EpubMeta {
  /**
   * Set when the book's library file can no longer be read (deleted from the
   * sandbox, or the file system refused it). The card is badged and offers the
   * recovery: remove the entry, then import the file again.
   */
  unavailable?: 'unreadable' | 'error';
}

/**
 * The stored library metadata could not be read.
 *
 * This is deliberately an error and not an empty list: `readAll()` used to
 * return `[]` on any failure, so a transient `AsyncStorage` read failure showed
 * an empty shelf — and the next write then persisted that empty list, wiping
 * every stored book. Writers now fail instead of overwriting a list they could
 * not read.
 */
export class EpubLibraryUnreadableError extends Error {
  constructor(cause?: unknown) {
    const detail = cause instanceof Error ? cause.message : String(cause ?? 'unknown error');
    super(`EPUB library metadata could not be read: ${detail}`);
    this.name = 'EpubLibraryUnreadableError';
  }
}

const STORAGE_KEY = 'lp_epub_library_v1';

/**
 * Explicit "the reader was closed" flag (user request: a book closed by the
 * reader's close button must STAY closed across tab navigation and app
 * relaunch — no auto-open on return). Keyed per L2 primary subtag because the
 * bookshelf itself is per-L2. Cleared whenever a book is opened again, so the
 * normal resume behavior returns.
 */
const READER_CLOSED_KEY = 'lp_epub_reader_closed_v1';

/** Mark the reader as closed for this L2 (persists across app relaunch). */
export async function setReaderClosed(l2Code: string): Promise<void> {
  try {
    await AsyncStorage.setItem(READER_CLOSED_KEY, JSON.stringify({ l2: l2Code }));
  } catch { /* non-critical */ }
}

/** Clear the closed flag for this L2 (called when a book is opened). */
export async function clearReaderClosed(l2Code: string): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(READER_CLOSED_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as { l2?: string };
    if (parsed?.l2 === l2Code) await AsyncStorage.removeItem(READER_CLOSED_KEY);
  } catch { /* non-critical */ }
}

/** Whether the reader was explicitly closed for this L2 (latches the
 *  bookshelf against the mount-time auto-open). */
export async function isReaderClosed(l2Code: string): Promise<boolean> {
  try {
    const raw = await AsyncStorage.getItem(READER_CLOSED_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { l2?: string };
    return parsed?.l2 === l2Code;
  } catch {
    return false;
  }
}

/**
 * Which book the user had open, per L2 (SPEC-065 resume behaviour).
 *
 * The reader may only auto-open a book on mount when the user left one open:
 * this is written when a book is opened and cleared when the user explicitly
 * closes the book (the reader's close button, which returns to the shelf). A
 * fresh install, a fresh language, or a closed reader shows the shelf instead of
 * snapping back into a book the user never had open.
 *
 * Companion to the `readerClosed` latch above: the latch records "closed" for a
 * language, this records "open, and which book" — so the auto-open also lands on
 * the book that was actually open rather than merely the most recently read one.
 */
const LAST_OPEN_KEY = 'lp_epub_last_open_v1';

/** Record that the book with local handle `handleId` is open for this L2. */
export async function setLastOpenBook(l2Code: string, handleId: string): Promise<void> {
  try {
    await AsyncStorage.setItem(LAST_OPEN_KEY, JSON.stringify({ l2: l2Code, id: handleId }));
  } catch { /* non-critical */ }
}

/** Clear the open-book record (the user explicitly closed the reader). */
export async function clearLastOpenBook(l2Code: string): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(LAST_OPEN_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as { l2?: string };
    if (parsed?.l2 === l2Code) await AsyncStorage.removeItem(LAST_OPEN_KEY);
  } catch { /* non-critical */ }
}

/** The local handle id of the book left open for this L2, or null when the
 *  reader was closed (or no book has ever been opened in this language). */
export async function getLastOpenBook(l2Code: string): Promise<string | null> {
  try {
    const raw = await AsyncStorage.getItem(LAST_OPEN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { l2?: string; id?: string };
    if (parsed?.l2 !== l2Code || typeof parsed.id !== 'string') return null;
    return parsed.id;
  } catch {
    return null;
  }
}

/** Directory holding imported EPUB files + extracted covers. */
export const LIBRARY_DIR = FileSystem.documentDirectory + 'epub_library/';

/** Legacy single-book state (pre-bookshelf useEpub) — migrated once. */
export const LEGACY_STATE_PATH = FileSystem.documentDirectory + 'epub_state.json';

export function libraryFileUri(id: string): string {
  return LIBRARY_DIR + id;
}

export async function ensureLibraryDir(): Promise<void> {
  try {
    await FileSystem.makeDirectoryAsync(LIBRARY_DIR, { intermediates: true });
  } catch {
    // Already exists.
  }
}

/** Older builds persisted covers with a doubled scheme (`file://file://…`)
 *  because documentDirectory/cacheDirectory already include `file://`.
 *  Normalize on every read so existing books show their covers without
 *  re-importing (and any later save persists the corrected value). */
function normalizeCoverUrl(coverUrl: string | null): string | null {
  if (coverUrl && coverUrl.startsWith('file://file://')) {
    return coverUrl.slice('file://'.length);
  }
  return coverUrl;
}

/**
 * Re-anchor a cover URI stored under an OLD app container onto the CURRENT
 * one (iOS changes the app-container UUID on every reinstall/update, which
 * turned every persisted absolute cover path stale after an app update —
 * covers then fell back to placeholders while the books themselves still
 * opened, because their paths are recomputed at open time).
 *
 * Strategy: if the stored URI doesn't exist but its path tail matches a file
 * in the CURRENT library dir, return the re-anchored current URI (and let the
 * caller persist it). Returns the (possibly normalized) original when the
 * file already exists or no re-anchor target can be derived.
 */
async function reanchorCoverUrl(coverUrl: string | null): Promise<string | null> {
  if (!coverUrl?.startsWith('file://')) return coverUrl;
  const info = await FileSystem.getInfoAsync(coverUrl);
  if (info.exists) return coverUrl;
  // Candidate path in the current container: same file-name tail.
  const tail = coverUrl.split('/').pop();
  if (!tail) return coverUrl;
  const candidate = libraryFileUri(tail);
  const candidateInfo = await FileSystem.getInfoAsync(candidate);
  if (candidateInfo.exists) {
    log(`[LP Mobile] 📖 cover re-anchored after container change: ${coverUrl} → ${candidate}`);
    return candidate;
  }
  log(`[LP Mobile] 📖 cover missing (no re-anchor target): stored=${coverUrl} tried=${candidate}`);
  return coverUrl;
}

/**
 * Read the whole library list.
 *
 * Throws `EpubLibraryUnreadableError` when the stored value cannot be read, so
 * callers never mistake "I could not read it" for "there are no books" — a
 * write on top of that mistake would destroy the library (see the class docs).
 * Only a genuinely absent key or unparseable content yields an empty list.
 */
async function readAll(): Promise<EpubMeta[]> {
  let raw: string | null;
  try {
    raw = await AsyncStorage.getItem(STORAGE_KEY);
  } catch (err) {
    // Transient storage failure — the stored list may be perfectly intact.
    throw new EpubLibraryUnreadableError(err);
  }
  if (!raw) return [];

  let arr: unknown;
  try {
    arr = JSON.parse(raw);
  } catch (err) {
    // Torn/corrupt metadata: there is nothing usable to keep, so start empty
    // (the book files are still on disk and re-import fine) — but say so.
    epubStoreErr(`library metadata is corrupt (${err instanceof Error ? err.message : String(err)}) — starting from an empty library`);
    return [];
  }
  if (!Array.isArray(arr)) {
    epubStoreErr(`library metadata is not a list (${typeof arr}) — starting from an empty library`);
    return [];
  }

  const out: EpubMeta[] = [];
  let persisted = false;
  for (const b of arr) {
    // Normalize the legacy doubled scheme, then re-anchor a stale absolute
    // path onto the current app container (iOS container UUID changes on
    // reinstall/update — see reanchorCoverUrl). Per-book try/catch: one
    // broken record must never blank the whole shelf.
    let coverUrl: string | null = null;
    try {
      coverUrl = await reanchorCoverUrl(normalizeCoverUrl(b?.coverUrl ?? null));
    } catch {
      coverUrl = normalizeCoverUrl(b?.coverUrl ?? null);
    }
    if (coverUrl !== b?.coverUrl) persisted = true; // persist the fix below
    out.push({ ...b, coverUrl });
  }
  if (persisted) {
    log('[LP Mobile] 📖 persisting re-anchored cover URIs to storage');
    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(out));
    } catch (err) {
      // Not fatal: the in-memory list is correct and the next write retries.
      epubStoreErr(`could not persist re-anchored cover URIs: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return out;
}

async function writeAll(items: EpubMeta[]): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(items));
}

/**
 * Upsert a book, merging with any existing record so progress survives
 * re-uploads of the same file.
 */
export async function saveEpub(meta: EpubMeta, merge = true): Promise<void> {
  const items = await readAll();
  const idx = items.findIndex((b) => b.id === meta.id);
  if (idx === -1) {
    items.unshift(meta);
  } else {
    const existing = items[idx]!;
    const updated = merge
      ? {
          ...existing,
          ...meta,
          // Progress fields survive re-import unless the caller explicitly
          // overwrites them (meta values win when provided non-null).
          lastLocation: meta.lastLocation ?? existing.lastLocation,
          readChars: meta.readChars || existing.readChars,
          totalChars: meta.totalChars || existing.totalChars,
          // Identity/sync fields are never wiped by an import that could not
          // compute them (a failed hash, or a caller building a fresh meta).
          bookId: meta.bookId ?? existing.bookId,
          contentDigest: meta.contentDigest ?? existing.contentDigest,
          syncLocation: meta.syncLocation ?? existing.syncLocation,
          syncUpdatedAt: meta.syncUpdatedAt ?? existing.syncUpdatedAt,
          addedAt: existing.addedAt,
        }
      : meta;
    items.splice(idx, 1);
    items.unshift(updated);
  }
  await writeAll(items);
}

/** One stored book by local handle id, or null when it is not in the library. */
export async function getEpub(id: string): Promise<EpubMeta | null> {
  const items = await readAll();
  return items.find((b) => b.id === id) ?? null;
}

/** Update metadata fields without touching the rest. */
export async function updateEpubMeta(id: string, patch: Partial<EpubMeta>): Promise<void> {
  const items = await readAll();
  const idx = items.findIndex((b) => b.id === id);
  if (idx === -1) return;
  items[idx] = { ...items[idx]!, ...patch };
  await writeAll(items);
}

/** List all stored books (metadata only), sorted by last read (newest first). */
export async function listEpubs(): Promise<EpubSummary[]> {
  const items = await readAll();
  items.sort((a, b) => (b.lastReadAt ?? 0) - (a.lastReadAt ?? 0));
  return items;
}

/** Delete a book's metadata + library files. */
export async function deleteEpub(meta: EpubMeta): Promise<void> {
  const items = await readAll();
  const next = items.filter((b) => b.id !== meta.id);
  if (next.length !== items.length) await writeAll(next);
  await deleteEpubFiles(meta);
}

/** Remove the library file and cover (best effort). */
export async function deleteEpubFiles(meta: EpubMeta): Promise<void> {
  try { await FileSystem.deleteAsync(libraryFileUri(meta.id)); } catch { /* already gone */ }
  // A staged copy left behind by an interrupted import (see the import path).
  try { await FileSystem.deleteAsync(`${libraryFileUri(meta.id)}.importing`, { idempotent: true }); } catch { /* already gone */ }
  if (meta.coverUrl?.startsWith('file://')) {
    // coverUrl is a full file:// URI — pass it through as-is (slice(7) would
    // strip the scheme and make the delete target a bare path).
    try { await FileSystem.deleteAsync(meta.coverUrl); } catch { /* already gone */ }
  }
}

/** Legacy single-book state shape (pre-bookshelf reader). */
export interface LegacyEpubState {
  fileName: string;
  fileUri: string;
  chapterHref: string | null;
  lastAnchor: string | null;
}

/** Read the legacy single-book state if its file still exists (no clear). */
export async function readLegacyState(): Promise<LegacyEpubState | null> {
  try {
    const info = await FileSystem.getInfoAsync(LEGACY_STATE_PATH);
    if (!info.exists) return null;
    const raw = await FileSystem.readAsStringAsync(LEGACY_STATE_PATH);
    const st: LegacyEpubState = JSON.parse(raw);
    const fileInfo = await FileSystem.getInfoAsync(st.fileUri);
    if (!fileInfo.exists) return null;
    return st;
  } catch {
    return null;
  }
}

/** Delete the legacy single-book state file. */
export async function clearLegacyState(): Promise<void> {
  try { await FileSystem.deleteAsync(LEGACY_STATE_PATH); } catch { /* already gone */ }
}
