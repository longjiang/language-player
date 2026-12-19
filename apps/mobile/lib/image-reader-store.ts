/**
 * Persistent image-reader gallery (SPEC-090 § Persistence, SPEC-090 § The
 * gallery is per language, SPEC-130 Phase 0).
 *
 * Before this store the mobile gallery lived in component `useState`, so an
 * image the user was reading vanished on restart, and it was one global list
 * rather than one per L2. This mirrors `lib/epub-store.ts`:
 *
 * - one JSON **index** in AsyncStorage (`lp_image_reader_v1`), keyed by L2;
 * - the image **bytes** as files under
 *   `documentDirectory/image_reader/<l2>/<id>.<ext>`;
 * - the current selection is part of the index, so reopening the reader lands
 *   on the image the user last viewed in that language.
 *
 * Bytes are never stored in AsyncStorage: a gallery of a few page photos is
 * megabytes of base64, which is exactly what AsyncStorage/LevelDB cannot hold.
 *
 * Error discipline (same as the EPUB store): a failed read or write is logged
 * on the error channel and returns null / resolves — it must never throw into
 * the reader, which stays usable in memory for the rest of the session.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import { log, logwarn, logerr } from '@/lib/logger';
import type { RecognitionFailure } from '@/lib/reader-recognition-state';

/** AsyncStorage key holding `{ [l2]: PersistedImageGallery }`. */
const STORAGE_KEY = 'lp_image_reader_v1';

/** One image as persisted in the index (no base64 — `uri` points at the file). */
export interface PersistedImageEntry {
  id: string;
  /** File name the image was added as (sidebar label fallback). */
  name: string;
  /** LLM title from the OCR markdown's `# heading`; null when it had none. */
  title: string | null;
  /** OCR markdown body (empty until the image has been read). */
  md: string;
  /** `file://` URI of the stored image bytes. */
  uri: string;
  /** Legacy marker for an OCR failure saved before typed failure categories. */
  error?: boolean;
  /** Last OCR attempt failed (retryable in place). No raw diagnostics. */
  recognitionFailure?: RecognitionFailure;
  /** `IMAGE_READER_OCR_PROMPT_REVISION` that produced `md`. Absent on entries
   *  written before revisions existed, which is what marks them stale
   *  (SPEC-090 § Cache). */
  ocrRevision?: number;
  /** Unix ms when the image was added — stable ordering on restore. */
  addedAt: number;
  /** Text the model judged hard to read, held until the user accepts it
   *  (SPEC-090 § Low-quality images). Persisted so a restart does not reveal
   *  text the user was never shown. */
  unconfirmed?: boolean;
  /** The last upload attempt failed (SPEC-130 § Upload failed). Persisted so the
   *  strip survives a restart, and so a reload does not retry before the user has
   *  seen why. */
  syncError?: boolean;
  /** Forced Re-recognize attempts used for this image on this device
   *  (SPEC-090 § Re-recognize). Local-only; never synced. */
  reRecognizeCount?: number;
  /** SHA-256 of the downscaled copy — the shelf's key for this image
   *  (SPEC-130). Absent on entries added before images synced, and backfilled
   *  in the background; without it the reader cannot tell whether a shelf item
   *  is already in this device's gallery. */
  sha256?: string;
}

export interface PersistedImageGallery {
  entries: PersistedImageEntry[];
  /** The image the user was last viewing, or null for an empty gallery. */
  currentId: string | null;
}

/** An image handed to `saveImageGallery` from the reader. */
export interface SaveImageEntry {
  id: string;
  name: string;
  title: string | null;
  md: string;
  /** Base64 data URL for an image still in memory (a fresh pick/capture/paste,
   *  or a re-save of one). When present its bytes are written to the gallery
   *  directory and become the persisted `uri`. */
  dataUrl?: string | null;
  /** Existing `file://` gallery URI (a restored entry). */
  uri?: string | null;
  recognitionFailure?: RecognitionFailure;
  /** `IMAGE_READER_OCR_PROMPT_REVISION` the entry's `md` came from. */
  ocrRevision?: number;
  /** Preserved from a restored entry so re-saving does not reset the order. */
  addedAt?: number;
  /** Preserved from the in-memory entry, so the shelf key survives a save. */
  sha256?: string;
  /** Preserved so a failed upload is still marked after a restart. */
  syncError?: boolean;
  /** Preserved so the local Re-recognize budget survives a restart. */
  reRecognizeCount?: number;
}

export interface SaveImageGallery {
  entries: SaveImageEntry[];
  currentId: string | null;
}

/** Root directory of every stored image. */
export const IMAGE_READER_DIR = `${FileSystem.documentDirectory ?? ''}image_reader/`;

/** Directory for one language's images (mirrors `epub_library/`). */
export function imageReaderDir(l2: string): string {
  return `${IMAGE_READER_DIR}${l2 || 'untagged'}/`;
}

/** Storage path for one image's bytes. */
export function imageFileUri(l2: string, id: string, ext: string): string {
  return `${imageReaderDir(l2)}${id}.${ext}`;
}

/** Image file extension for a data URL or a bare content type.
 *
 *  Both forms reach this: the picker hands over a `data:` URL, while a shelf
 *  row carries a plain mime (`image/png`). Only the `data:` form used to be
 *  parsed, so a shelf download's `image/png` fell through to `jpg` and a PNG
 *  was stored under a `.jpg` name (and rebuilt later as a JPEG data URL). */
export function extForMime(mimeOrDataUrl: string): string {
  const declared = mimeOrDataUrl.match(/^data:([^;,]+)/)?.[1];
  const mime = declared ?? (/[/.]/.test(mimeOrDataUrl) ? mimeOrDataUrl : '');
  if (/png/i.test(mime)) return 'png';
  if (/webp/i.test(mime)) return 'webp';
  if (/gif/i.test(mime)) return 'gif';
  if (/heic|heif/i.test(mime)) return 'heic';
  return 'jpg';
}

/** MIME type for a stored image's file extension (used to rebuild a data URL
 *  when a restored image still needs OCR). */
export function mimeForImageFile(uri: string): string {
  const ext = uri.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'gif') return 'image/gif';
  if (ext === 'heic' || ext === 'heif') return 'image/heic';
  return 'image/jpeg';
}

interface StoredIndex {
  [l2: string]: PersistedImageGallery;
}

/** Serializes index reads/writes so two overlapping saves cannot interleave a
 *  read-modify-write and drop one another's entry. */
let writeChain: Promise<unknown> = Promise.resolve();

/**
 * Warn when a language has image files but no index.
 *
 * That is the state an AsyncStorage reset, a failed read, or a container move
 * leaves behind: the bytes survive, the index does not. It is the condition that
 * made the old prune path destructive, so it is reported explicitly; the prune
 * guard below is what keeps the files.
 */
async function noteLostIndex(l2: string): Promise<void> {
  try {
    const names = await FileSystem.readDirectoryAsync(imageReaderDir(l2));
    if (names.length === 0) return;
    // non-info-level: possible data loss — the stack trace shows which read lost
    // the index while the bytes survived.
    logwarn(
      `[image-reader] no index for "${l2}" but ${names.length} image file(s) on disk — the gallery did not load`,
    );
  } catch {
    // No directory: nothing stored for this language.
  }
}

async function readIndex(): Promise<StoredIndex> {
  const raw = await AsyncStorage.getItem(STORAGE_KEY);
  if (!raw) return {};
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  return parsed as StoredIndex;
}

async function writeIndex(index: StoredIndex): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(index));
}

/**
 * Load the persisted gallery for one language, or null when there is none.
 *
 * Entries whose image file has gone missing are dropped (they can no longer be
 * displayed and would render as broken thumbnails); the pruned index is written
 * back so the loss is not re-reported on every launch. A failed read returns
 * null after logging — the reader then starts empty but works.
 */
export async function loadImageGallery(l2: string): Promise<PersistedImageGallery | null> {
  const key = l2 || 'untagged';
  try {
    const index = await readIndex();
    const gallery = index[key];
    if (!gallery || !Array.isArray(gallery.entries)) {
      // Files without an index: keep them (see indexLostL2s).
      await noteLostIndex(key);
      return null;
    }

    const kept: PersistedImageEntry[] = [];
    let missing = 0;
    for (const entry of gallery.entries) {
      if (!entry || typeof entry.id !== 'string') continue;
      let exists = false;
      try {
        exists = (await FileSystem.getInfoAsync(entry.uri)).exists;
      } catch {
        // The file system could not answer — keep the entry rather than
        // claiming the image is lost.
        exists = true;
      }
      if (exists) kept.push(entry);
      else missing++;
    }
    if (missing > 0) {
      logwarn(`[image-reader] ${missing} stored image(s) for "${key}" are missing — dropping them from the gallery`); // non-info-level: unexpected data loss — a stack trace is needed to tell a purge from a bad path
    }
    // Keep the stored selection only when it still resolves; otherwise fall
    // back to the first image (the reader must always open on something).
    const currentId = kept.some((e) => e.id === gallery.currentId)
      ? gallery.currentId
      : (kept[0]?.id ?? null);
    log(`[image-reader] gallery restored for "${key}": ${kept.length} image(s), current=${currentId ?? '(none)'}`);
    const result: PersistedImageGallery = { entries: kept, currentId };
    if (missing > 0 || currentId !== gallery.currentId) {
      await saveImageGallery(l2, {
        entries: kept.map((e) => ({ ...e, dataUrl: null })),
        currentId,
      });
    }
    return result;
  } catch (err) {
    // non-info-level: the gallery could not be read — the stack trace is what
    // identifies whether storage or JSON is at fault.
    logerr(`[image-reader] could not read the gallery for "${key}": ${(err as Error)?.message ?? err}`);
    return null;
  }
}

/**
 * Persist one language's gallery: write the bytes of any image that is still a
 * data URL, write the index, then delete files no entry refers to.
 *
 * Resolves with the gallery as stored (each entry carrying its `file://` URI),
 * or null when the index write failed. Never throws: the reader keeps the
 * gallery in memory, it just would not survive a restart, and that failure is
 * logged on the error channel.
 */
export function saveImageGallery(
  l2: string,
  gallery: SaveImageGallery,
): Promise<PersistedImageGallery | null> {
  const run = async (): Promise<PersistedImageGallery | null> => {
    const key = l2 || 'untagged';
    const dir = imageReaderDir(key);
    try {
      await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
    } catch {
      // Already exists.
    }

    const entries: PersistedImageEntry[] = [];
    for (const entry of gallery.entries) {
      if (!entry || typeof entry.id !== 'string') continue;
      let uri = entry.uri ?? null;
      if (entry.dataUrl?.startsWith('data:')) {
        // Write the bytes to the gallery directory. The file name is derived
        // from the id, so a re-save of the same image overwrites in place
        // instead of leaving a copy behind.
        const ext = extForMime(entry.dataUrl);
        const target = imageFileUri(key, entry.id, ext);
        const base64 = entry.dataUrl.split(',')[1] ?? '';
        if (base64) {
          try {
            await FileSystem.writeAsStringAsync(target, base64, {
              encoding: FileSystem.EncodingType.Base64,
            });
            uri = target;
            log(`[image-reader] stored image ${entry.id} (${base64.length} b64 chars) → ${target}`);
          } catch (err) {
            // non-info-level: the write failed — stack trace needed to tell a
            // full disk from a bad path. The entry is skipped rather than
            // stored with a URI pointing at a file that is not there.
            logerr(`[image-reader] could not store image ${entry.id}: ${(err as Error)?.message ?? err}`);
          }
        }
      }
      if (!uri) continue; // nothing displayable to persist
      entries.push({
        id: entry.id,
        name: entry.name ?? entry.id,
        title: entry.title ?? null,
        md: entry.md ?? '',
        uri,
        ...(entry.recognitionFailure ? { recognitionFailure: entry.recognitionFailure } : {}),
        ...(entry.ocrRevision ? { ocrRevision: entry.ocrRevision } : {}),
        // The shelf key must survive a save, or the rail re-offers an image this
        // device already holds (it is matched by sha256).
        ...(entry.sha256 ? { sha256: entry.sha256 } : {}),
        ...(entry.syncError ? { syncError: true } : {}),
        ...(entry.reRecognizeCount ? { reRecognizeCount: entry.reRecognizeCount } : {}),
        addedAt: entry.addedAt ?? Date.now(),
      });
    }

    const stored: PersistedImageGallery = {
      entries,
      // The stored selection must point at an entry that is actually stored
      // (the image it referred to may have just been removed): a restart then
      // lands on the first image instead of on a selection that cannot resolve.
      currentId: gallery.currentId && entries.some((e) => e.id === gallery.currentId)
        ? gallery.currentId
        : (entries[0]?.id ?? null),
    };

    try {
      const index = await readIndex();
      index[key] = stored;
      await writeIndex(index);
      log(`[image-reader] gallery saved for "${key}": ${entries.length} image(s), current=${stored.currentId ?? '(none)'}`);
    } catch (err) {
      // non-info-level: a failed gallery write means the gallery will not
      // survive a restart; the stack trace identifies why.
      logerr(`[image-reader] could not save the gallery for "${key}": ${(err as Error)?.message ?? err}`);
      return null;
    }

    await pruneOrphanFiles(key, new Set(entries.map((e) => e.uri.split('/').pop() ?? '')));
    return stored;
  };

  const next = writeChain.then(run, run);
  writeChain = next.catch(() => {});
  return next;
}

/** Delete image files in one language's directory that no entry refers to (the
 *  user removed an image, or it failed to persist). Best effort. */
async function pruneOrphanFiles(l2: string, keep: Set<string>): Promise<void> {
  const dir = imageReaderDir(l2);
  try {
    const names = await FileSystem.readDirectoryAsync(dir);
    // An empty gallery must never be read as "delete everything": a lost or
    // unreadable index would otherwise destroy every image in the directory.
    if (keep.size === 0 && names.length > 0) {
      // non-info-level: possible data loss — the stack trace identifies which
      // save produced an empty gallery with files still present.
      logwarn(
        `[image-reader] refusing to prune "${l2}": ${names.length} file(s) on disk, none referenced by the gallery`,
      );
      return;
    }
    for (const name of names) {
      if (keep.has(name)) continue;
      try {
        await FileSystem.deleteAsync(`${dir}${name}`, { idempotent: true });
        log(`[image-reader] pruned orphan image file ${name}`);
      } catch {
        // Leave it: it is unreferenced and will be retried on the next save.
      }
    }
  } catch {
    // The directory may not exist yet (nothing stored) — nothing to prune.
  }
}

/**
 * Read a stored image back into a data URL (the OCR path needs a data URL, and
 * a restored entry only has its file URI). Returns null when the file cannot be
 * read.
 */
export async function readImageDataUrl(uri: string): Promise<string | null> {
  try {
    const base64 = await FileSystem.readAsStringAsync(uri, {
      encoding: FileSystem.EncodingType.Base64,
    });
    if (!base64) return null;
    return `data:${mimeForImageFile(uri)};base64,${base64}`;
  } catch (err) {
    // non-info-level: a stored image that can no longer be read is a real
    // failure (purged file) — the stack trace identifies it.
    logerr(`[image-reader] could not read stored image ${uri}: ${(err as Error)?.message ?? err}`);
    return null;
  }
}
