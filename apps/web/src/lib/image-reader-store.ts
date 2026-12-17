/**
 * IndexedDB-backed image reader gallery storage.
 *
 * Persists the image reader's gallery (each loaded image's base64 data URL +
 * OCR result + human-readable title, and the current selection) so it survives
 * navigating away or a page refresh. Images can be large (base64), so the
 * gallery is stored as one IndexedDB record rather than localStorage.
 *
 * A gallery belongs to the L2 it was added under (SPEC-090 § The gallery is per
 * language): an image read under Chinese must not appear under Japanese, and the
 * per-language shelf limit (SPEC-130) needs to know which language an image
 * counts against. Records are keyed `gallery:<l2>`; the single pre-revision
 * `state` record is adopted by whichever language first reads it, then removed.
 */

const DB_NAME = 'lp-image-reader';
const DB_VERSION = 1;
const STORE_NAME = 'gallery';
/** The pre-revision single record — adopted once, by the language that reads first. */
const LEGACY_STATE_KEY = 'state';
const STAGED_KEY_PREFIX = 'staged:';

/** A picker/drop handoff from the dashboard into the full Image Reader flow. */
export interface StagedImageFile {
  name: string;
  type: string;
  dataUrl: string;
  lastModified?: number;
}

/**
 * Keep files selected in the dashboard's empty Image Reader widget until the
 * reader mounts. The full screen then feeds them through its normal addFiles
 * pipeline (validation, downscale, shelf admission, OCR), so the widget does
 * not grow a second import path. IndexedDB handles large data URLs that would
 * overflow localStorage.
 */
export async function stageImageFiles(l2: string, files: StagedImageFile[]): Promise<void> {
  if (files.length === 0) return;
  const db = await openDB();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(files, `${STAGED_KEY_PREFIX}${l2}`);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/** Take and clear the staged handoff for one language. */
export async function takeStagedImageFiles(l2: string): Promise<StagedImageFile[]> {
  const db = await openDB();
  try {
    const key = `${STAGED_KEY_PREFIX}${l2}`;
    const staged = await read<StagedImageFile[]>(db, key);
    if (!staged || staged.length === 0) return [];
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    return staged;
  } finally {
    db.close();
  }
}

/** One record per language, so each language keeps its own gallery. */
function galleryKey(l2: string): string {
  return `gallery:${l2}`;
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
    };
    req.onsuccess = () => {
      const db = req.result;
      // Never hold a connection that blocks another tab's upgrade.
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    // Another tab holding an older version open would otherwise leave this
    // request pending forever (every gallery read/write would hang).
    req.onblocked = () => reject(new DOMException('IndexedDB open blocked by another tab', 'BlockedError'));
  });
}

/** Persisted entry (blocks are derived from `md` on load, so they're omitted). */
export interface ImageReaderPersistedEntry {
  id: string;
  name: string;
  dataUrl: string;
  title?: string;
  md: string;
  error?: boolean;
  /** `IMAGE_READER_OCR_PROMPT_REVISION` that produced `md`. Absent on entries
   *  written before revisions existed, which is exactly what marks them stale
   *  (SPEC-090 § Cache). */
  ocrRevision?: number;
  /** SHA-256 of the downscaled copy — the shelf's key for this image
   *  (SPEC-130). Absent on entries added before images synced, and backfilled
   *  in the background; without it the reader cannot tell whether a shelf item
   *  is already in this device's gallery. */
  sha256?: string;
  /** The last upload attempt failed (SPEC-130 § Upload failed). Persisted so the
   *  strip survives a reload. */
  syncError?: boolean;
  /** Text the model judged hard to read, held until the user accepts it
   *  (SPEC-090 § Low-quality images). Persisted so a reload does not reveal
   *  text the user was never shown. */
  unconfirmed?: boolean;
  /** Forced Re-recognize attempts used for this image on this device
   *  (SPEC-090 § Re-recognize). Local-only; never synced. */
  reRecognizeCount?: number;
  /** When the image was added (ms). The sidebar is one chronological list of
   *  local and online-only images, newest at the bottom (SPEC-090 § Sidebar);
   *  entries saved before this field existed sort as the oldest. */
  addedAt?: number;
}

export interface PersistedImageGallery {
  entries: ImageReaderPersistedEntry[];
  currentId: string | null;
}

export async function saveImageGallery(
  l2: string,
  gallery: PersistedImageGallery,
): Promise<void> {
  const db = await openDB();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(gallery, galleryKey(l2));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    // Close every connection: a leaked one blocks a future version upgrade
    // (`onblocked` never settles), which is the same class of hang we avoid
    // elsewhere in the reader stores.
    db.close();
  }
}

/**
 * Load the persisted gallery, or `null` when there is nothing to restore.
 *
 * Rejects with the raw IndexedDB error when the record cannot be read at all —
 * e.g. Chromium's `NotReadableError` for a large value whose blob file was
 * deleted ("Data lost due to missing file…irrecoverable"), which is how an
 * image gallery holding several base64 images usually fails. The caller
 * classifies it (`isUnreadableRecordError`) and tells the user; the next save
 * simply overwrites the dead record, so the gallery recovers by itself.
 */
export async function loadImageGallery(l2: string): Promise<PersistedImageGallery | null> {
  const db = await openDB();
  try {
    const own = await read<PersistedImageGallery>(db, galleryKey(l2));
    if (own) return own;
    return await adoptLegacyGallery(db, l2);
  } finally {
    db.close();
  }
}

function read<T>(db: IDBDatabase, key: string): Promise<T | null> {
  return new Promise<T | null>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(key);
    req.onsuccess = () => resolve((req.result as T) ?? null);
    req.onerror = () => reject(req.error);
    tx.onabort = () => reject(tx.error ?? req.error ?? new Error('gallery read aborted'));
  });
}

/**
 * Adopt the pre-revision single gallery the first time any language opens it.
 *
 * The old record held images added before galleries were per-language, so it
 * cannot be attributed to the language the user was in at the time. Giving it to
 * the language that opens first keeps every image reachable; removing the
 * legacy key afterwards means a second language cannot adopt the same images
 * again (which would duplicate them across shelves).
 */
async function adoptLegacyGallery(
  db: IDBDatabase,
  l2: string,
): Promise<PersistedImageGallery | null> {
  const legacy = await read<PersistedImageGallery>(db, LEGACY_STATE_KEY);
  if (!legacy || legacy.entries.length === 0) return null;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put({ ...legacy }, galleryKey(l2));
    tx.objectStore(STORE_NAME).delete(LEGACY_STATE_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
  return legacy;
}
