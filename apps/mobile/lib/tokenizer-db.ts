/**
 * Lemma table storage layer for offline lemmatization (SPEC-018 Phase 2a).
 *
 * Stores downloaded {surface → [lemma, ...]} mapping tables in the same
 * SQLite database as the offline dictionary (`dictionary.db`). Each
 * language gets its own `lemma_{l2}` table.
 *
 * Schema (in dictionary.db):
 *   lemma_{l2}   — one table per downloaded language
 *                   surface TEXT PRIMARY KEY  — inflected word form
 *                   lemmas TEXT NOT NULL       — JSON array of lemma strings
 *   lemma_meta    — per-language download metadata
 *                   l2 TEXT PRIMARY KEY
 *                   downloaded_at TEXT NOT NULL
 *                   entry_count INTEGER NOT NULL
 *                   size_bytes INTEGER
 */

import * as SQLite from 'expo-sqlite';
import { Directory, File, Paths } from 'expo-file-system';
import { openDictionaryDB, withDictionaryDbWrite } from './dictionary-db';
import { log } from '@/lib/logger';

// ── Constants ────────────────────────────────

const CHUNK_SIZE = 500;

/**
 * Lemma-table insert batch size. Larger than CHUNK_SIZE on purpose: the
 * 500-row statements made a 491k-row Spanish table take ~5 minutes because
 * each execAsync is a native bridge call. 10,000 rows keeps each statement
 * well under SQLite's limits while cutting bridge round-trips ~20x.
 */
const LEMMA_INSERT_CHUNK_SIZE = 10_000;

export interface LemmaTableProgress {
  phase: 'fetch' | 'parse' | 'insert';
  /** Fetched JSON payload size in bytes (fetch phase). */
  bytes?: number;
  /** Rows processed so far / total rows (insert phase). */
  processed?: number;
  total?: number;
}

/**
 * Version stamp for downloaded lemma tables (SPEC-018 cap policy, 2026-08-08).
 * Bump when the download policy or table source changes so existing installs
 * re-download instead of keeping stale rows. v4 adds the SPEC-139 participle
 * primary/alternative order (`puesto -> [puesto, poner]`).
 */
// SPEC-139 adds reviewed Spanish enclitics. Keep other downloads current.
function lemmaTableVersion(l2: string): number {
  return l2 === 'es' ? 5 : 4;
}

/**
 * Oldest table version that stays readable while an upgrade downloads.
 * A v2 table is usable (correct lemmas for the pre-SPEC-139 export); a v3
 * table is current (carries the audited correction order). Keeping the floor
 * below the current version avoids degrading offline users to Snowball while
 * the corrected table is fetched.
 */
const LEMMA_TABLE_MIN_VERSION = 2;

/** Escape a string for safe inclusion in a SQL string literal. */
function esc(s: string): string {
  return s.replace(/'/g, "''");
}

// ── Schema ───────────────────────────────────

/**
 * Ensure the lemma_meta table exists (shared across all languages).
 * Called once when the DB is opened.
 */
async function ensureLemmaMeta(db: SQLite.SQLiteDatabase): Promise<void> {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS lemma_meta (
      l2 TEXT PRIMARY KEY,
      downloaded_at TEXT NOT NULL,
      entry_count INTEGER NOT NULL,
      size_bytes INTEGER,
      version INTEGER NOT NULL DEFAULT 1
    );
  `);
  // Migrate tables created before the version column existed (default to v1,
  // which is stale after the cap-policy change — hasLemmaTable will miss it).
  try {
    await db.execAsync('ALTER TABLE lemma_meta ADD COLUMN version INTEGER NOT NULL DEFAULT 1');
  } catch {
    // Column already exists — fine.
  }
}

/**
 * Create the lemma_{l2} table for a language if it doesn't exist.
 */
async function ensureLemmaTable(db: SQLite.SQLiteDatabase, l2: string): Promise<void> {
  const safeL2 = l2.replace(/-/g, '_');
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS lemma_${safeL2} (
      surface TEXT PRIMARY KEY,
      lemmas TEXT NOT NULL
    );
  `);
  // surface is already indexed by the PRIMARY KEY. Older installs also carry
  // a redundant idx_lemma_*_surface index that doubles every insert's B-tree
  // work; drop it on re-download.
  await db.execAsync(`DROP INDEX IF EXISTS idx_lemma_${safeL2}_surface`);
}

// ── Public API ───────────────────────────────

/**
 * Check if a lemma table has been downloaded for a language.
 */
export async function hasLemmaTable(l2: string): Promise<boolean> {
  const db = await openDictionaryDB();
  const row = await db.getFirstAsync<{ cnt: number }>(
    'SELECT COUNT(*) as cnt FROM lemma_meta WHERE l2 = ? AND version >= ?',
    [l2, LEMMA_TABLE_MIN_VERSION],
  );
  return (row?.cnt ?? 0) > 0;
}

/**
 * Check whether the installed table is the current version. A v2 table is
 * readable (hasLemmaTable) but not current, so the background refresh still
 * runs without leaving the user without a table.
 */
export async function isLemmaTableCurrent(l2: string): Promise<boolean> {
  const db = await openDictionaryDB();
  const row = await db.getFirstAsync<{ cnt: number }>(
    'SELECT COUNT(*) as cnt FROM lemma_meta WHERE l2 = ? AND version >= ?',
    [l2, lemmaTableVersion(l2)],
  );
  return (row?.cnt ?? 0) > 0;
}

/**
 * Get lemma table metadata for a language, or null if not downloaded.
 */
export async function getLemmaMeta(l2: string): Promise<{
  l2: string;
  downloaded_at: string;
  entry_count: number;
  size_bytes: number | null;
  version: number;
} | null> {
  const db = await openDictionaryDB();
  return db.getFirstAsync(
    'SELECT l2, downloaded_at, entry_count, size_bytes, version FROM lemma_meta WHERE l2 = ?',
    [l2],
  );
}

/**
 * Look up lemmas for a surface form in the downloaded lemma table.
 * Returns an array of lemma strings, or null if not found.
 */
export async function lookupLemma(
  l2: string,
  surface: string,
): Promise<string[] | null> {
  try {
    const db = await openDictionaryDB();
    const safeL2 = l2.replace(/-/g, '_');
    const row = await db.getFirstAsync<{ lemmas: string }>(
      `SELECT lemmas FROM lemma_${safeL2} WHERE surface = ?`,
      [surface],
    );
    if (!row) return null;
    return JSON.parse(row.lemmas) as string[];
  } catch {
    // Table doesn't exist or query failed — no lemma data for this language
    return null;
  }
}

/**
 * Look up lemmas for many surface forms in one query (chunked to stay under
 * SQLite's variable limit). Returns a map of surface → lemma list for the
 * forms found; surfaces with no entry are absent from the map.
 */
export async function lookupLemmasBatch(
  l2: string,
  surfaces: string[],
): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  const unique = [...new Set(surfaces.filter((s) => s.length > 0))];
  if (unique.length === 0) return out;

  try {
    const db = await openDictionaryDB();
    const safeL2 = l2.replace(/-/g, '_');
    for (let i = 0; i < unique.length; i += CHUNK_SIZE) {
      const chunk = unique.slice(i, i + CHUNK_SIZE);
      const placeholders = chunk.map(() => '?').join(', ');
      const rows = await db.getAllAsync<{ surface: string; lemmas: string }>(
        `SELECT surface, lemmas FROM lemma_${safeL2} WHERE surface IN (${placeholders})`,
        chunk,
      );
      for (const row of rows ?? []) {
        try {
          out.set(row.surface, JSON.parse(row.lemmas) as string[]);
        } catch {
          // Corrupt row — skip
        }
      }
    }
    return out;
  } catch {
    // Table doesn't exist or query failed — no lemma data for this language
    return out;
  }
}

/**
 * Store a full lemma table (batch insert).
 *
 * @param l2 - Language code
 * @param entries - Array of [surface, lemmas] tuples (lemmas is string[])
 * @param sizeBytes - Estimated download size for metadata
 */
export async function storeLemmaTable(
  l2: string,
  entries: Array<[string, string[]]>,
  sizeBytes?: number,
  onProgress?: (processed: number, total: number) => void,
): Promise<void> {
  return withDictionaryDbWrite(async () => {
    const db = await openDictionaryDB();
    await ensureLemmaMeta(db);
    await ensureLemmaTable(db, l2);

    const safeL2 = l2.replace(/-/g, '_');
    const started = Date.now();
    log(`[DictDB] lemma table insert start — l2: ${l2} rows: ${entries.length}`);

    // Bulk insert in a single transaction: each execAsync previously committed
    // on its own (fsync per chunk), which made full-table downloads (e.g. bg
    // 427k rows) take minutes. One commit at the end makes it seconds.
    await db.withExclusiveTransactionAsync(async (txn) => {
      // Delete existing data (re-download scenario)
      await txn.execAsync(`DELETE FROM lemma_${safeL2}`);

      let lastProgressAt = 0;
      for (let i = 0; i < entries.length; i += LEMMA_INSERT_CHUNK_SIZE) {
        const chunk = entries.slice(i, i + LEMMA_INSERT_CHUNK_SIZE);
        const values = chunk
          .map(([surface, lemmas]) => `('${esc(surface)}', '${esc(JSON.stringify(lemmas))}')`)
          .join(', ');
        await txn.execAsync(`INSERT OR REPLACE INTO lemma_${safeL2} (surface, lemmas) VALUES ${values}`);
        // Throttle UI progress to ~4 Hz; always report the final row so the
        // bar lands at 100%. Without this, a 500k-row table fires ~1000 state
        // updates and React chokes ("Maximum update depth exceeded").
        const processed = Math.min(i + chunk.length, entries.length);
        const now = Date.now();
        if (processed === entries.length || now - lastProgressAt >= 250) {
          lastProgressAt = now;
          onProgress?.(processed, entries.length);
        }
      }
    });

    // Store metadata
    await db.runAsync(
      'INSERT OR REPLACE INTO lemma_meta (l2, downloaded_at, entry_count, size_bytes, version) VALUES (?, datetime(\'now\'), ?, ?, ?)',
      [l2, entries.length, sizeBytes ?? null, lemmaTableVersion(l2)],
    );
    log(`[DictDB] ✅ lemma table insert done — l2: ${l2} rows: ${entries.length} took: ${Date.now() - started}ms`);
  });
}

/**
 * Delete a lemma table for a language (e.g., when dictionary is deleted).
 */
export async function deleteLemmaTable(l2: string): Promise<void> {
  await withDictionaryDbWrite(async () => {
    const db = await openDictionaryDB();
    const safeL2 = l2.replace(/-/g, '_');
    await db.execAsync(`DROP TABLE IF EXISTS lemma_${safeL2}`);
    await db.runAsync('DELETE FROM lemma_meta WHERE l2 = ?', [l2]);
  });
}

/**
 * Download a lemma table from the server and store it in SQLite.
 *
 * @param l2 - Language code (ISO 639-1 or 639-3)
 * @param apiUrl - Python server base URL
 * @param limit - Optional row cap (SPEC-018 cap policy). Omitted = full table.
 *
 * Returns true if download succeeded, false if it failed (network error,
 * server doesn't have data for this language, etc.).
 */
export async function downloadLemmaTable(
  l2: string,
  apiUrl: string,
  limit?: number,
  signal?: AbortSignal,
  onProgress?: (progress: LemmaTableProgress) => void,
): Promise<boolean> {
  try {
    const url = `${apiUrl}/lemmatization/export?l2=${encodeURIComponent(l2)}&format=json${limit ? `&limit=${limit}` : ''}`;
    const started = Date.now();
    log(`[DictDB] lemma table download start — l2: ${l2} url: ${url}`);
    onProgress?.({ phase: 'fetch' });
    const response = await fetch(url, { signal });
    if (!response.ok) return false;

    const buf = await response.arrayBuffer();
    const bytes = buf.byteLength;
    log(`[DictDB] lemma table fetched — l2: ${l2} bytes: ${bytes} took: ${Date.now() - started}ms`);
    onProgress?.({ phase: 'parse', bytes });
    const data = JSON.parse(new TextDecoder().decode(buf)) as { table: Record<string, string[]> };
    if (!data.table || Object.keys(data.table).length === 0) return false;

    const entries: Array<[string, string[]]> = Object.entries(data.table);
    log(`[DictDB] lemma table parsed — l2: ${l2} rows: ${entries.length}`);
    onProgress?.({ phase: 'insert', total: entries.length });
    await storeLemmaTable(
      l2,
      entries,
      bytes,
      (processed, total) => onProgress?.({ phase: 'insert', processed, total }),
    );
    log(`[DictDB] ✅ lemma table download done — l2: ${l2} took: ${Date.now() - started}ms`);
    return true;
  } catch (e) {
    log(`[DictDB] ❌ lemma table download failed — l2: ${l2} error: ${(e as Error)?.message ?? e}`);
    if (signal?.aborted) throw e;
    return false;
  }
}

// ── Phase 2c: kuromoji data pack ────────────────────────────────────
// Downloaded IPADIC dictionary files (.dat.gz) stored on the device
// filesystem for kuromoji's Japanese morphological analysis.
// Hosted as a zip archive at GET /lemmatization/download?l2=ja.

const TOKENIZER_DIR = `${Paths.document.uri}tokenizers/`;

/**
 * Files that make up the kuromoji IPADIC dictionary data pack.
 * Same file list as kuromoji's DictionaryLoader.load() expects.
 */
export const KROMOJI_DICT_FILES = [
  'base.dat.gz',
  'check.dat.gz',
  'tid.dat.gz',
  'tid_pos.dat.gz',
  'tid_map.dat.gz',
  'cc.dat.gz',
  'unk.dat.gz',
  'unk_pos.dat.gz',
  'unk_map.dat.gz',
  'unk_char.dat.gz',
  'unk_compat.dat.gz',
  'unk_invoke.dat.gz',
];

/**
 * Check if the kuromoji data pack has been downloaded for a language.
 *
 * @param l2 - Language code (e.g., 'ja')
 * @returns true if all required dictionary files exist on disk
 */
export async function hasKuromojiData(l2: string): Promise<boolean> {
  const dir = `${TOKENIZER_DIR}${l2}/`;
  try {
    return KROMOJI_DICT_FILES.every((f) => new File(`${dir}${f}`).exists);
  } catch {
    return false;
  }
}

/**
 * Get the local filesystem path for a language's kuromoji data directory.
 *
 * @param l2 - Language code
 * @returns Absolute path ending with '/' where .dat.gz files are stored
 */
export function getKuromojiDataPath(l2: string): string {
  return `${TOKENIZER_DIR}${l2}/`;
}

/**
 * Download the kuromoji IPADIC data pack for a language and extract it
 * to the device filesystem.
 *
 * The server hosts a zip archive at GET /lemmatization/download?l2=ja
 * containing all .dat.gz files. We download the zip, extract each file,
 * and store them individually in {TOKENIZER_DIR}{l2}/.
 *
 * Returns true if download and extraction succeeded, false on any error
 * (network error, server unavailable, corrupt zip, etc.).
 */
export async function downloadKuromojiData(
  l2: string,
  apiUrl: string,
  onProgress?: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<boolean> {
  const dir = new Directory(`${TOKENIZER_DIR}${l2}/`);
  // Extract into a staging directory and swap at the end: the previous
  // implementation deleted the target directory on ANY failure, so a failed
  // re-download destroyed a pack that was working (the tokenizer then fell back
  // to regex for good). Same rule as the precompiled dictionary save.
  const stagingDir = new Directory(`${TOKENIZER_DIR}${l2}.partial/`);
  const zipPath = `${TOKENIZER_DIR}${l2}.zip`;

  try {
    // Start from a clean staging directory
    if (stagingDir.exists) stagingDir.delete();
    stagingDir.create({ intermediates: true, idempotent: true });

    // Download the zip archive from the server
    const zipFile = new File(zipPath);
    if (zipFile.exists) zipFile.delete();
    await File.downloadFileAsync(
      `${apiUrl}/lemmatization/download?l2=${encodeURIComponent(l2)}`,
      zipFile,
      {
        idempotent: true,
        signal,
        onProgress: (progress) => {
          if (progress.totalBytes > 0) {
            onProgress?.(0.9 * Math.min(1, progress.bytesWritten / progress.totalBytes));
          } else if (progress.bytesWritten > 0) {
            onProgress?.(0.9 * 0.1);
          }
        },
      },
    );

    // Read the zip as raw bytes (no base64 round-trip)
    const zipData = await zipFile.bytes();

    // Decompress zip using fflate (pure JS, no native deps, already installed)
    const { unzipSync } = await import('fflate');
    const unzipped = unzipSync(zipData);

    // Write each extracted file into the STAGING directory
    const files = Object.entries(unzipped).filter(([filePath]) =>
      KROMOJI_DICT_FILES.includes(filePath)
    );
    if (files.length === 0) throw new Error('Tokenizer pack contains no dictionary files');
    for (let i = 0; i < files.length; i++) {
      // Only extract known .dat.gz files (ignore metadata/readme)
      if (signal?.aborted) throw new Error('Download cancelled');
      const [filePath, content] = files[i]!;
      const fullPath = `${stagingDir.uri}${filePath}`;
      const out = new File(fullPath);
      out.create({ intermediates: true, overwrite: true });
      out.write(content);
      onProgress?.(0.9 + 0.1 * ((i + 1) / files.length));
    }

    // Swap: stage the old pack aside, promote the new one, then drop the old.
    // The complete pack is on disk before anything is removed.
    if (dir.exists) {
      const oldDir = new Directory(`${TOKENIZER_DIR}${l2}.old/`);
      if (oldDir.exists) oldDir.delete();
      dir.move(oldDir);
      try {
        stagingDir.move(dir);
      } catch (e) {
        // Put the previous pack back before reporting the failure.
        try { if (oldDir.exists) oldDir.move(dir); } catch { /* best effort */ }
        throw e;
      }
      try { if (oldDir.exists) oldDir.delete(); } catch { /* best effort */ }
    } else {
      stagingDir.move(dir);
    }

    // Clean up the zip file
    if (zipFile.exists) zipFile.delete();

    return true;
  } catch (e) {
    // Drop the partial extraction, keep whatever pack was already there.
    try {
      if (stagingDir.exists) stagingDir.delete();
      const zipFile = new File(zipPath);
      if (zipFile.exists) zipFile.delete();
    } catch {}
    if (signal?.aborted) throw e;
    // Silent failure — non-fatal, falls back to regex + surface-as-lemma
    return false;
  }
}

/**
 * Delete kuromoji data pack files for a language from the device.
 *
 * @param l2 - Language code
 */
export async function deleteKuromojiData(l2: string): Promise<void> {
  const dir = new Directory(`${TOKENIZER_DIR}${l2}/`);
  if (dir.exists) dir.delete();
  // Also clean up any leftover zip and staging/rollback directories from an
  // interrupted download.
  const zipFile = new File(`${TOKENIZER_DIR}${l2}.zip`);
  if (zipFile.exists) zipFile.delete();
  for (const suffix of ['.partial', '.old']) {
    const leftover = new Directory(`${TOKENIZER_DIR}${l2}${suffix}/`);
    if (leftover.exists) leftover.delete();
  }
}
