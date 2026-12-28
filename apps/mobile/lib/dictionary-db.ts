/**
 * Offline dictionary storage layer using expo-sqlite.
 *
 * Stores downloaded dictionary entries and LLM-generated cache entries
 * for offline word lookup. Uses a separate SQLite database file
 * (`dictionary.db`) from the main app database.
 *
 * Schema:
 *   dict_{l2}    — one table per downloaded language, stores full
 *                  DictionaryEntry as JSON with indexed head and alternate
 *                  columns (alternate = traditional script for zh/yue/lzh)
 *   llm_cache     — shared table for LLM-generated entries
 *   dict_meta     — per-language download metadata
 */

import * as SQLite from 'expo-sqlite';
import { Directory, File, Paths } from 'expo-file-system';
import { decomposeWordId, isSameEntryId, type DictionaryEntry, type DictMeta, type SavedWordFilterMetadata } from '@langplayer/shared';
import { dictDbLogger } from '@/lib/logger';
import {
  applyOfflineBands,
  applyOfflineMetadataBands,
  getBandSidecarMeta,
  type OfflineMetadataBandEntry,
  deleteAllBandSidecars,
  deleteBandSidecar,
  type StoredBandMeta,
} from './band-sidecar';

const { log, logwarn, logerr } = dictDbLogger;

// ── Constants ────────────────────────────────

const DB_NAME = 'dictionary.db';
const CHUNK_SIZE = 500;

/** Per-language precompiled dictionary files live in Documents/dictionaries. */
const DICTIONARIES_DIR_URI = `${Paths.document.uri}dictionaries`;
const DICTIONARIES_DIR_PATH = DICTIONARIES_DIR_URI.replace(/^file:\/\//, '');

const l2DbCache = new Map<string, SQLite.SQLiteDatabase>();
const l2OpenPromises = new Map<string, Promise<SQLite.SQLiteDatabase | null>>();
const l2MigratedDefs = new Set<string>();

/** Escape a string for safe inclusion in a SQL string literal. */
function esc(s: string): string {
  return s.replace(/'/g, "''");
}

/** Escape a string or return NULL. */
function escOrNull(s: string | null): string {
  if (s === null || s === undefined) return 'NULL';
  return `'${esc(s)}'`;
}

// ── Singleton ─────────────────────────────────

let _db: SQLite.SQLiteDatabase | null = null;
let _dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

/**
 * Serialize writes to the shared dictionary.db.
 *
 * Lemma-table inserts use an exclusive SQLite transaction on their own
 * connection. Without a queue, a concurrent download (or delete) writing to
 * the same database from the main connection fails immediately with
 * SQLITE_BUSY ("database is locked"). The queue makes writers wait for each
 * other instead.
 */
let dictionaryDbWriteQueue: Promise<unknown> = Promise.resolve();

export function withDictionaryDbWrite<T>(fn: () => Promise<T>): Promise<T> {
  const run = dictionaryDbWriteQueue.then(fn, fn);
  dictionaryDbWriteQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/**
 * Open (or reuse) the dictionary SQLite database.
 * Idempotent — safe to call multiple times.
 */
export async function openDictionaryDB(): Promise<SQLite.SQLiteDatabase> {
  if (_db) return _db;
  if (_dbPromise) return _dbPromise;

  _dbPromise = (async () => {
    _db = await SQLite.openDatabaseAsync(DB_NAME);

    // Enable WAL mode for better concurrent read/write performance
    await _db.execAsync('PRAGMA journal_mode=WAL');
    await _db.execAsync('PRAGMA synchronous=NORMAL');
    // Larger page cache for bulk downloads and lookups (~8 MB).
    await _db.execAsync('PRAGMA cache_size=-8192');
    // Backstop for writers that bypass the queue: wait up to 30s for a
    // lock held by an exclusive transaction instead of failing immediately.
    await _db.execAsync('PRAGMA busy_timeout=30000');

    // ── Shared tables (created once) ──
    await _db.execAsync(`
      CREATE TABLE IF NOT EXISTS llm_cache (
        text TEXT NOT NULL,
        l1 TEXT NOT NULL,
        l2 TEXT NOT NULL,
        entry_json TEXT NOT NULL,
        created_at TEXT DEFAULT (datetime('now')),
        PRIMARY KEY (text, l1, l2)
      );

      CREATE TABLE IF NOT EXISTS dict_meta (
        l2 TEXT PRIMARY KEY,
        downloaded_at TEXT NOT NULL,
        entry_count INTEGER NOT NULL,
        size_bytes INTEGER,
        version TEXT
      );

      -- SPEC-137: version of the offline band sidecar installed per language.
      CREATE TABLE IF NOT EXISTS band_meta (
        l2 TEXT PRIMARY KEY,
        downloaded_at TEXT NOT NULL,
        band_version TEXT NOT NULL,
        ladder_version TEXT,
        has_bands INTEGER NOT NULL DEFAULT 0,
        has_hsk INTEGER NOT NULL DEFAULT 0,
        band_entries INTEGER NOT NULL DEFAULT 0,
        size_bytes INTEGER
      );
    `);

    // ── Clean up orphaned dict tables from crashed downloads ──
    await _cleanupOrphanedDicts(_db);

    // ── Backfill alternate script column on pre-existing downloads ──
    await migrateDictTables(_db);

    // Reclaim free pages left by previous download/delete cycles. This is a
    // cheap PRAGMA check on normal opens and only VACUUMs when there is
    // meaningful free space to reclaim.
    await shrinkDictionaryDB(_db);

    return _db;
  })();

  try {
    return await _dbPromise;
  } catch (err) {
    // A failed open (a corrupt or unreadable dictionary.db, a full disk, a
    // locked file) must NOT be memoized: the next call would hand back the same
    // rejected promise for the rest of the session, permanently disabling the
    // offline dictionary with no way to recover but a relaunch.
    _db = null;
    _dbPromise = null;
    logerr(`📚 dictionary DB could not be opened — it will be retried on the next lookup: ${(err as Error)?.message ?? err}`); // non-info-level: caught storage exception — stack trace needed
    throw err;
  }
}

/**
 * Drop any dict_{l2} tables that have no corresponding dict_meta entry.
 * These are left behind when the app crashes or reloads mid-download —
 * partial data that was never completed. Without cleanup, they waste
 * storage and cause hasOfflineDictionary to return false anyway
 * (since it checks dict_meta, not table existence).
 */
async function _cleanupOrphanedDicts(db: SQLite.SQLiteDatabase): Promise<void> {
  try {
    const tables = await db.getAllAsync<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'dict_%' AND name != 'dict_meta'"
    );
    if (tables.length === 0) return;

    const metas = await db.getAllAsync<{ l2: string }>('SELECT l2 FROM dict_meta');
    const validL2s = new Set(metas.map((m) => m.l2));

    let droppedAny = false;
    for (const t of tables) {
      // Extract l2 from table name: dict_ja → ja, dict_zh_Hans → zh-Hans
      const l2 = t.name.slice(5).replace(/_/g, '-');
      if (!validL2s.has(l2)) {
        log('[DictDB] 🧹 cleaning up orphaned table:', t.name, '(no dict_meta entry — likely crashed mid-download)');
        await db.execAsync(`DROP TABLE IF EXISTS ${t.name}`);
        droppedAny = true;
      }
    }
    if (droppedAny) {
      await shrinkDictionaryDB(db);
    }
  } catch {
    // Best-effort cleanup
  }
}

/**
 * Reclaim free pages left behind by dropped dictionary tables.
 *
 * SQLite keeps dropped-table pages in the database file unless VACUUM (or
 * incremental vacuum) reclaims them. Repeated download → delete cycles
 * otherwise grow dictionary.db forever and slow down later re-downloads.
 */
async function shrinkDictionaryDB(db: SQLite.SQLiteDatabase): Promise<void> {
  try {
    const row = await db.getFirstAsync<{ freelist_count: number }>(
      'PRAGMA freelist_count'
    );
    if ((row?.freelist_count ?? 0) > 1024) {
      log('[DictDB] 🧹 VACUUM — reclaiming', row!.freelist_count, 'free pages');
      const start = Date.now();
      await db.execAsync('VACUUM');
      log('[DictDB] ✅ VACUUM done — took', Date.now() - start, 'ms');
    }
  } catch (e) {
    log('[DictDB] ⚠️ VACUUM failed:', e);
  }
}

/**
 * Close the dictionary database. Useful for cleanup or testing.
 */
export async function closeDictionaryDB(): Promise<void> {
  const db = _db;
  // Reset first: a failing close must not leave a dead handle memoized.
  _db = null;
  _dbPromise = null;
  if (db) {
    try {
      await db.closeAsync();
    } catch (err) {
      logwarn(`📚 closing the dictionary DB failed: ${(err as Error)?.message ?? err}`);
    }
  }
}

// ── Per-language precompiled dictionaries ─────────────────

/** Stable file name for a language's precompiled dictionary. */
export function dictionaryDbFileName(l2: string): string {
  return `dict_${l2.replace(/-/g, '_')}.db`;
}

/** File handle for a language's precompiled dictionary. */
export function dictionaryDbFile(l2: string): File {
  return new File(DICTIONARIES_DIR_URI, dictionaryDbFileName(l2));
}

async function ensureDictionariesDir(): Promise<void> {
  const dir = new Directory(DICTIONARIES_DIR_URI);
  dir.create({ intermediates: true, idempotent: true });
}

/**
 * Open a downloaded per-language dictionary DB, or null if it hasn't been
 * downloaded yet. Handles are cached per language for fast lookups.
 */
export async function openOfflineDictionaryDB(
  l2: string,
): Promise<SQLite.SQLiteDatabase | null> {
  const file = dictionaryDbFile(l2);
  if (!file.exists) return null;

  const cached = l2DbCache.get(l2);
  if (cached) return cached;

  // Dedupe concurrent opens (e.g. TokenizedText hydrating many tokens at
  // once) so we don't create N connections or run the migration N times.
  const existingOpen = l2OpenPromises.get(l2);
  if (existingOpen) return existingOpen;

  const openPromise = (async (): Promise<SQLite.SQLiteDatabase | null> => {
    await ensureDictionariesDir();
    log('[DictDB] opening precompiled dict file — l2:', l2, 'file:', dictionaryDbFileName(l2));
    const db = await SQLite.openDatabaseAsync(
      dictionaryDbFileName(l2),
      {},
      DICTIONARIES_DIR_PATH,
    );
    await migratePrecompiledDefinitions(db, l2);
    l2DbCache.set(l2, db);
    return db;
  })();

  l2OpenPromises.set(l2, openPromise);
  try {
    return await openPromise;
  } finally {
    l2OpenPromises.delete(l2);
  }
}

/**
 * Backfill a column from entry_json in one native SQLite statement (JSON1).
 * Returns false when JSON1 isn't available so callers fall back to the JS
 * row-by-row path.
 */
async function tryNativeJsonBackfill(
  db: SQLite.SQLiteDatabase,
  table: string,
  kind: 'alternate' | 'definitions',
): Promise<boolean> {
  try {
    if (kind === 'alternate') {
      await db.execAsync(
        `UPDATE ${table}
         SET alternate = json_extract(entry_json, '$.alternate')
         WHERE alternate IS NULL AND json_valid(entry_json)`,
      );
    } else {
      await db.execAsync(
        `UPDATE ${table}
         SET definitions = (
           SELECT group_concat(
             CASE WHEN json_each.value IS NOT NULL AND json_each.value <> '' THEN json_each.value END,
             '|'
           )
           FROM json_each(entry_json, '$.definitions')
         )
         WHERE (definitions IS NULL OR definitions = '') AND json_valid(entry_json)`,
      );
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Older precompiled files (before `definitions` was added) get a definitions
 * column backfilled from entry_json so English-definition search works
 * offline without forcing a re-download.
 */
async function migratePrecompiledDefinitions(
  db: SQLite.SQLiteDatabase,
  l2: string,
): Promise<void> {
  if (l2MigratedDefs.has(l2)) return;
  const table = dictTableName(l2);
  try {
    const cols = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${table})`);
    if (!cols.some((c) => c.name === 'definitions')) {
      log('[DictDB] 🧬 adding definitions column — l2:', l2, 'table:', table);
      await db.execAsync(`ALTER TABLE ${table} ADD COLUMN definitions TEXT`);
    }

    // Native JSON1 backfill: one statement instead of loading every row into
    // JS and running hundreds of UPDATE batches (117K rows used to stall the
    // download at "finalizing" for minutes).
    if (await tryNativeJsonBackfill(db, table, 'definitions')) {
      log('[DictDB] ✅ native definitions backfill — l2:', l2, 'table:', table);
      l2MigratedDefs.add(l2);
      return;
    }

    const rows = await db.getAllAsync<{ id: string; entry_json: string }>(
      `SELECT id, entry_json FROM ${table} WHERE definitions IS NULL OR definitions = ''`,
    );
    if (rows.length > 0) {
      log('[DictDB] 🧬 backfilling definitions — l2:', l2, 'rows:', rows.length);
      for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
        log('[DictDB] 🧬 definitions chunk', i / CHUNK_SIZE + 1, '/', Math.ceil(rows.length / CHUNK_SIZE));
        const chunk = rows.slice(i, i + CHUNK_SIZE);
        const statements = chunk.map((r) => {
          let definitions = '';
          try {
            const entry = JSON.parse(r.entry_json) as DictionaryEntry;
            definitions = (entry.definitions ?? []).filter(Boolean).join('|');
          } catch {
            // Corrupt row — leave definitions empty.
          }
          return `UPDATE ${table} SET definitions='${esc(definitions)}' WHERE id='${esc(r.id)}';`;
        }).join('');
        if (statements) await db.execAsync(statements);
      }
    }
    l2MigratedDefs.add(l2);
  } catch (e) {
    logwarn('[DictDB] ⚠️ precompiled definitions migration failed — l2:', l2, 'error:', (e as Error)?.message ?? e);
  }
}

/** Close and drop the cached handle for one language (e.g. before delete). */
export async function closeOfflineDictionaryDB(l2: string): Promise<void> {
  const db = l2DbCache.get(l2);
  if (db) {
    try { await db.closeAsync(); } catch { /* already closed */ }
    l2DbCache.delete(l2);
  }
}

/**
 * Replace a language's dictionary file **after validating the replacement**.
 *
 * The gzipped payload has already been decompressed by the caller. This writes
 * it to a temp file, validates that temp file (opens it, checks the table and
 * `dict_meta`), and only then moves it over the destination — so a failed write
 * *or a corrupt payload* leaves the previously downloaded dictionary in place.
 *
 * The previous implementation moved the temp file over the destination first and
 * then deleted the destination when validation failed, which destroyed a working
 * dictionary and left the user with none (the docstring claimed the opposite).
 */
export async function savePrecompiledDictionary(
  l2: string,
  dbBytes: Uint8Array,
): Promise<DictMeta> {
  await ensureDictionariesDir();
  // The cached handle points at the file being replaced.
  await closeOfflineDictionaryDB(l2);

  const finalFile = dictionaryDbFile(l2);
  const tmpName = `${dictionaryDbFileName(l2)}.tmp`;
  const tmpFile = new File(DICTIONARIES_DIR_URI, tmpName);
  if (tmpFile.exists) tmpFile.delete();

  try {
    tmpFile.write(dbBytes);
  } catch (e) {
    deleteTempArtifacts(tmpFile);
    throw e;
  }

  // Validate the temp file BEFORE touching the existing dictionary.
  let meta: DictMeta;
  try {
    meta = await readPrecompiledMeta(tmpName, l2, dbBytes.length);
  } catch (e) {
    deleteTempArtifacts(tmpFile);
    throw e;
  }
  deleteTempSidecars(tmpName);

  await tmpFile.move(finalFile, { overwrite: true });
  // The new file must be migrated on its first open (the memo is per language,
  // and the replaced file may already have been through it).
  l2MigratedDefs.delete(l2);
  log('[DictDB] 💾 saved precompiled dict — l2:', l2, 'file:', dictionaryDbFileName(l2), 'bytes:', dbBytes.length);

  meta.size_bytes = finalFile.size;
  return meta;
}

/** Temp-file sidecar journals (`-wal` / `-shm`) left by opening it. */
function deleteTempSidecars(tmpName: string): void {
  for (const suffix of ['-wal', '-shm']) {
    try {
      const sidecar = new File(DICTIONARIES_DIR_URI, `${tmpName}${suffix}`);
      if (sidecar.exists) sidecar.delete();
    } catch { /* best effort */ }
  }
}

/** Remove the temp file and its sidecars (validation failed). */
function deleteTempArtifacts(tmpFile: File): void {
  try { if (tmpFile.exists) tmpFile.delete(); } catch { /* best effort */ }
  deleteTempSidecars(tmpFile.name);
}

/**
 * Open a candidate dictionary file by name and read its metadata, throwing when
 * it is not a usable dictionary. Closes the handle before returning.
 */
async function readPrecompiledMeta(
  name: string,
  l2: string,
  sizeBytes: number,
): Promise<DictMeta> {
  let db: SQLite.SQLiteDatabase;
  try {
    db = await SQLite.openDatabaseAsync(name, {}, DICTIONARIES_DIR_PATH);
  } catch (e) {
    throw new Error(`Precompiled dictionary could not be opened (${(e as Error)?.message ?? e})`);
  }
  try {
    const table = dictTableName(l2);
    const tableCheck = await db.getFirstAsync<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM ${table}`,
    );
    if (tableCheck === undefined) {
      throw new Error(`Precompiled dictionary is missing table ${table}`);
    }
    const meta = await db.getFirstAsync<DictMeta>(
      'SELECT l2, downloaded_at, entry_count, size_bytes, version FROM dict_meta WHERE l2 = ?',
      [l2],
    );
    if (!meta) throw new Error('Precompiled dictionary is missing dict_meta');
    meta.size_bytes = sizeBytes;
    return meta;
  } finally {
    try { await db.closeAsync(); } catch { /* already closed */ }
  }
}

/**
 * Read metadata embedded in a per-language DB file. Falls back to the central
 * dict_meta table for dictionaries downloaded with the old insert path.
 */
export async function getDictMetaForL2(l2: string): Promise<DictMeta | null> {
  let l2Db: SQLite.SQLiteDatabase | null = null;
  try {
    l2Db = await openOfflineDictionaryDB(l2);
  } catch {
    l2Db = null;
  }
  if (l2Db) {
    try {
      const fileMeta = await l2Db.getFirstAsync<DictMeta>(
        'SELECT l2, downloaded_at, entry_count, size_bytes, version FROM dict_meta WHERE l2 = ?',
        [l2],
      );
      if (fileMeta) return fileMeta;
    } catch (e) {
      // A precompiled file that opens but cannot be queried: fall back to the
      // central table instead of rejecting (the download list calls this).
      logwarn('[DictDB] precompiled dict_meta query failed — l2:', l2, 'error:', (e as Error)?.message ?? e);
    }
  }
  // The central DB may itself be unopenable: report "no meta" rather than
  // rejecting into the offline-dictionaries screen.
  try {
    const db = await openDictionaryDB();
    return await getDictMeta(db, l2);
  } catch (e) {
    logwarn('[DictDB] dict_meta lookup skipped — the central DB is unavailable — l2:', l2, 'error:', (e as Error)?.message ?? e);
    return null;
  }
}

// ── Table helpers ─────────────────────────────

/**
 * Validate an L2 language code for use in a table name.
 * Allows lowercase alphanumeric codes with optional hyphens
 * (e.g., "ja", "zh-Hans", "fsl").
 */
function sanitizeL2(l2: string): string {
  if (/^[a-z][a-zA-Z0-9-]*$/.test(l2)) return l2;
  throw new Error(`Invalid L2 code: "${l2}". Expected lowercase alphanumeric code.`);
}

function dictTableName(l2: string): string {
  return `dict_${sanitizeL2(l2).replace(/-/g, '_')}`;
}

/** True when the legacy central dictionary.db has a table for this L2. */
async function hasLegacyDictTable(
  db: SQLite.SQLiteDatabase,
  l2: string,
): Promise<boolean> {
  const row = await db.getFirstAsync<{ cnt: number }>(
    "SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type='table' AND name = ?",
    [dictTableName(l2)],
  );
  return (row?.cnt ?? 0) > 0;
}

/**
 * Create the dict_{l2} table (if it doesn't exist). Lookup indexes are
 * created separately by createDictIndexes() so bulk downloads can defer
 * index maintenance until after all rows are inserted.
 */
async function ensureDictTable(db: SQLite.SQLiteDatabase, l2: string): Promise<void> {
  const table = dictTableName(l2);
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS ${table} (
      id TEXT PRIMARY KEY,
      head TEXT NOT NULL,
      alternate TEXT,
      pronunciation TEXT,
      entry_json TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    );
  `);
}

/**
 * Create the head/alternate lookup indexes. Kept separate from table creation
 * so a bulk download can insert without index-maintenance overhead, then
 * build both indexes once at the end.
 */
async function createDictIndexes(db: SQLite.SQLiteDatabase, l2: string): Promise<void> {
  const table = dictTableName(l2);
  await db.execAsync(`
    CREATE INDEX IF NOT EXISTS idx_${table}_head ON ${table}(head COLLATE NOCASE);
    CREATE INDEX IF NOT EXISTS idx_${table}_alternate ON ${table}(alternate COLLATE NOCASE);
  `);
}

/**
 * One-time migration for dict tables downloaded before the alternate column
 * existed. Adds the column/index and backfills values from entry_json so
 * existing Chinese downloads segment and look up both simplified and
 * traditional text without forcing a re-download.
 *
 * Idempotent: already-migrated tables are skipped, and the backfill only
 * touches rows where alternate is still NULL, so a crash mid-migration just
 * resumes on the next app launch.
 */
async function migrateDictTables(db: SQLite.SQLiteDatabase): Promise<void> {
  try {
    const tables = await db.getAllAsync<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'dict_%' AND name != 'dict_meta'"
    );

    for (const { name } of tables) {
      const cols = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${name})`);
      if (!cols.some((c) => c.name === 'alternate')) {
        log('[DictDB] 🧬 migrating', name, '— adding alternate column');
        await db.execAsync(`ALTER TABLE ${name} ADD COLUMN alternate TEXT`);
        await db.execAsync(
          `CREATE INDEX IF NOT EXISTS idx_${name}_alternate ON ${name}(alternate COLLATE NOCASE)`
        );

        if (!(await tryNativeJsonBackfill(db, name, 'alternate'))) {
          const rows = await db.getAllAsync<{ id: string; entry_json: string }>(
            `SELECT id, entry_json FROM ${name} WHERE alternate IS NULL`
          );
          for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
            const statements = rows.slice(i, i + CHUNK_SIZE).map((r) => {
              let alternate: string | null = null;
              try {
                alternate = (JSON.parse(r.entry_json) as DictionaryEntry).alternate ?? null;
              } catch {
                // Corrupt row — leave alternate NULL
              }
              return `UPDATE ${name} SET alternate=${escOrNull(alternate)} WHERE id='${esc(r.id)}';`;
            }).join('');
            if (statements) await db.execAsync(statements);
          }
        }
        log('[DictDB] ✅ migrated', name, '— backfilled alternate column');
      }

      // Definitions column for English-definition search (same as server).
      if (!cols.some((c) => c.name === 'definitions')) {
        await db.execAsync(`ALTER TABLE ${name} ADD COLUMN definitions TEXT`);
      }
      if (await tryNativeJsonBackfill(db, name, 'definitions')) {
        log('[DictDB] ✅ native definitions backfill — table:', name);
        continue;
      }
      const defRows = await db.getAllAsync<{ id: string; entry_json: string }>(
        `SELECT id, entry_json FROM ${name} WHERE definitions IS NULL OR definitions = ''`
      );
      if (defRows.length > 0) {
        log('[DictDB] 🧬 migrating', name, '— backfilling definitions');
        for (let i = 0; i < defRows.length; i += CHUNK_SIZE) {
          log('[DictDB] 🧬 definitions chunk', i / CHUNK_SIZE + 1, '/', Math.ceil(defRows.length / CHUNK_SIZE));
          const statements = defRows.slice(i, i + CHUNK_SIZE).map((r) => {
            let definitions = '';
            try {
              const entry = JSON.parse(r.entry_json) as DictionaryEntry;
              definitions = (entry.definitions ?? []).filter(Boolean).join('|');
            } catch {
              // Corrupt row — leave definitions empty.
            }
            return `UPDATE ${name} SET definitions='${esc(definitions)}' WHERE id='${esc(r.id)}';`;
          }).join('');
          if (statements) await db.execAsync(statements);
        }
        log('[DictDB] ✅ migrated', name, '— backfilled definitions', defRows.length, 'rows');
      }
    }
  } catch (e) {
    log('[DictDB] ⚠️ dict table migration failed:', e);
  }
}

// ── Offline lookup ────────────────────────────

/**
 * Look up a word in the offline dictionary (exact match, case-insensitive).
 * Returns matching DictionaryEntry[] or null if not found.
 */
export async function lookupOffline(
  db: SQLite.SQLiteDatabase,
  text: string,
  l2: string,
  byDefinition = false,
  exactOnly = false,
): Promise<DictionaryEntry[] | null> {
  const table = dictTableName(l2);
  const seen = new Set<string>();
  const out: DictionaryEntry[] = [];
  const addRows = (rows: { entry_json: string }[] | null) => {
    for (const r of rows ?? []) {
      if (seen.has(r.entry_json)) continue;
      seen.add(r.entry_json);
      try {
        out.push(JSON.parse(r.entry_json) as DictionaryEntry);
      } catch {
        // Corrupt row — skip.
      }
    }
  };

  try {
    log('[DictDB] offline lookup — l2:', l2, 'text:', text, 'table:', table, 'byDefinition:', byDefinition);

    // 1. Exact head / alternate / pronunciation (server EdictLoader step 1–3).
    let rows = await db.getAllAsync<{ entry_json: string }>(
      `SELECT entry_json FROM ${table}
       WHERE head = ? COLLATE NOCASE
          OR alternate = ? COLLATE NOCASE
          OR pronunciation = ? COLLATE NOCASE`,
      [text, text, text],
    );
    addRows(rows);
    log('[DictDB] exact rows — l2:', l2, 'text:', text, 'rows:', rows?.length ?? 0);

    // Exact matches win — mirror the server lookup, which returns immediately
    // on an exact hit. Without this short-circuit, substring steps below add
    // noise for a tapped word (e.g. "остановиться" pulling in heads "но"/"ст").
    if (out.length > 0) {
      log('[DictDB] ✅ offline lookup exact hit — l2:', l2, 'text:', text, 'rows:', out.length);
      return out.slice(0, byDefinition ? 10 : 5);
    }

    // Exact-only mode (popup): don't pollute results with substring heads
    // like но/ст inside "остановиться". Full mode still runs below.
    if (exactOnly) {
      log('[DictDB] exact-only — no exact match, skipping fuzzy/substring — l2:', l2, 'text:', text);
      return null;
    }

    // 2. Fuzzy romaji substring (server EdictLoader step 4, len >= 3).
    const norm = text.toLowerCase().replace(/\s/g, '');
    if (norm.length >= 3) {
      rows = await db.getAllAsync<{ entry_json: string }>(
        `SELECT entry_json FROM ${table}
         WHERE length(pronunciation) >= 3 AND (
           LOWER(REPLACE(pronunciation, ' ', '')) LIKE ?
           OR ? LIKE LOWER(REPLACE(pronunciation, ' ', ''))
         )`,
        [`%${norm}%`, `%${norm}%`],
      );
      addRows(rows);
      log('[DictDB] romaji fuzzy rows — l2:', l2, 'text:', text, 'rows:', rows?.length ?? 0);
    }

    // 3. Query contains dictionary head (server EdictLoader step 5, len >= 2).
    if (text.length >= 2) {
      rows = await db.getAllAsync<{ entry_json: string }>(
        `SELECT entry_json FROM ${table} WHERE length(head) >= 2 AND instr(?, head) > 0`,
        [text],
      );
      addRows(rows);
      log('[DictDB] head-substring rows — l2:', l2, 'text:', text, 'rows:', rows?.length ?? 0);
    }

    // 4. English-definition search (server _lookup_word by_definition path,
    //    only for Latin-script queries like "eat").
    if (byDefinition && /^[a-zA-Z\s'-]+$/.test(text)) {
      rows = await db.getAllAsync<{ entry_json: string }>(
        `SELECT entry_json FROM ${table} WHERE LOWER(definitions) LIKE ?`,
        [`%${text.toLowerCase()}%`],
      );
      addRows(rows);
      log('[DictDB] definition rows — l2:', l2, 'text:', text, 'rows:', rows?.length ?? 0);
    }

    if (out.length > 0) {
      log('[DictDB] ✅ offline lookup hit — l2:', l2, 'text:', text, 'rows:', out.length);
      return out.slice(0, byDefinition ? 10 : 5);
    }
    return null;
  } catch (e) {
    // Table doesn't exist yet (not downloaded for this language)
    logwarn('[DictDB] ❌ offline lookup failed — l2:', l2, 'text:', text, 'table:', table, 'error:', (e as Error)?.message ?? e);
    return null;
  }
}

/**
 * Look up a word in the per-language precompiled DB, falling back to the
 * legacy central dictionary.db table for dictionaries downloaded before
 * precompiled files existed.
 */
export async function lookupOfflineByL2(
  l2: string,
  text: string,
  byDefinition = false,
  exactOnly = false,
): Promise<DictionaryEntry[] | null> {
  let l2Db: SQLite.SQLiteDatabase | null = null;
  const file = dictionaryDbFile(l2);
  try {
    l2Db = await openOfflineDictionaryDB(l2);
  } catch (e) {
    logwarn('[DictDB] ❌ failed to open precompiled dict — l2:', l2, 'file:', dictionaryDbFileName(l2), 'error:', (e as Error)?.message ?? e);
    l2Db = null;
  }
  if (l2Db) {
    try {
      log('[DictDB] precompiled lookup — l2:', l2, 'text:', text, 'file:', dictionaryDbFileName(l2));
      const results = await lookupOffline(l2Db, text, l2, byDefinition, exactOnly);
      if (results && results.length > 0) {
        return await applyOfflineBands(l2, results);
      }
      log('[DictDB] precompiled miss — l2:', l2, 'text:', text, '— falling back to legacy central table');
    } catch (e) {
      logwarn('[DictDB] ❌ precompiled lookup failed — l2:', l2, 'text:', text, 'error:', (e as Error)?.message ?? e);
    }
  } else {
    log('[DictDB] no precompiled file — l2:', l2, 'file exists:', file.exists, '— trying legacy central table');
  }

  // A central DB that cannot be opened (a corrupt/unreadable dictionary.db) or
  // queried means "no legacy result", not a failed lookup: the callers are the
  // dictionary popup's `.then(r => r ?? [])` chains, which dropped the rejection
  // and rendered nothing at all.
  try {
    const db = await openDictionaryDB();
    if (!(await hasLegacyDictTable(db, l2))) {
      log('[DictDB] legacy lookup skipped — no legacy table for l2:', l2);
      return null;
    }
    const legacy = await lookupOffline(db, text, l2, byDefinition, exactOnly);
    log('[DictDB] legacy result — l2:', l2, 'text:', text, 'rows:', legacy?.length ?? 0);
    return legacy ? await applyOfflineBands(l2, legacy) : null;
  } catch (e) {
    logwarn('[DictDB] legacy lookup skipped — the central DB is unavailable — l2:', l2, 'text:', text, 'error:', (e as Error)?.message ?? e);
    return null;
  }
}

/**
 * Batch exact-match offline lookups for many texts in one query per store.
 *
 * TokenizedText hydrates its shared cache with one call per language instead
 * of one SQLite round-trip per word. Matches the first step of
 * `lookupOffline()` (exact head / alternate / pronunciation); the popup's
 * on-demand `lookupOfflineByL2()` still runs the full fuzzy/substring chain
 * when a word is tapped, so no lookup behavior is lost.
 */
export async function lookupOfflineManyByL2(
  l2: string,
  texts: string[],
): Promise<Map<string, DictionaryEntry[]>> {
  const unique = [...new Set(texts.map((t) => t.trim()).filter(Boolean))];
  const out = new Map<string, DictionaryEntry[]>();
  const seenRaw = new Map<string, Set<string>>();
  if (unique.length === 0) return out;

  const collect = async (
    db: SQLite.SQLiteDatabase,
    missing: string[],
  ): Promise<void> => {
    if (missing.length === 0) return;
    const table = dictTableName(l2);
    const clauses = missing
      .map(() => '(head = ? COLLATE NOCASE OR alternate = ? COLLATE NOCASE OR pronunciation = ? COLLATE NOCASE)')
      .join(' OR ');
    const params = missing.flatMap((t) => [t, t, t]);
    const rows = await db.getAllAsync<{
      head: string;
      alternate: string | null;
      pronunciation: string | null;
      entry_json: string;
    }>(
      `SELECT head, alternate, pronunciation, entry_json FROM ${table} WHERE ${clauses}`,
      params,
    );

    for (const r of rows ?? []) {
      let entry: DictionaryEntry;
      try {
        entry = JSON.parse(r.entry_json) as DictionaryEntry;
      } catch {
        // Corrupt row — skip.
        continue;
      }
      for (const text of missing) {
        const t = text.toLowerCase();
        if (
          r.head?.toLowerCase() !== t &&
          r.alternate?.toLowerCase() !== t &&
          r.pronunciation?.toLowerCase() !== t
        ) continue;
        const seen = seenRaw.get(text) ?? new Set<string>();
        if (seen.has(r.entry_json)) continue;
        seen.add(r.entry_json);
        seenRaw.set(text, seen);
        const list = out.get(text);
        if (!list) {
          out.set(text, [entry]);
        } else if (list.length < 5) {
          list.push(entry);
        }
      }
    }
  };

  // Precompiled per-language files first; legacy central tables as fallback
  // for any words the precompiled store didn't resolve (same per-word
  // precedence as lookupOfflineByL2).
  try {
    const l2Db = await openOfflineDictionaryDB(l2);
    if (l2Db) {
      try {
        await collect(l2Db, unique);
      } catch (e) {
        logwarn('[DictDB] ❌ precompiled batch lookup failed — l2:', l2, 'error:', (e as Error)?.message ?? e);
      }
    }
  } catch (e) {
    logwarn('[DictDB] ❌ failed to open precompiled dict — l2:', l2, 'error:', (e as Error)?.message ?? e);
  }

  const missing = unique.filter((t) => !out.has(t));
  if (missing.length > 0) {
    try {
      const db = await openDictionaryDB();
      await collect(db, missing);
    } catch (e) {
      const msg = (e as Error)?.message ?? String(e);
      if (msg.includes('no such table')) {
        log('[DictDB] legacy batch lookup skipped — no legacy table for l2:', l2);
      } else {
        logwarn('[DictDB] ❌ legacy batch lookup failed — l2:', l2, 'error:', msg);
      }
    }
  }

  // SPEC-137: one overlay pass over every cached entry; the map holds the same
  // object references, so mutating them in place updates the cached entries.
  const batchedEntries = [...out.values()].flat();
  if (batchedEntries.length > 0) {
    await applyOfflineBands(l2, batchedEntries);
  }
  return out;
}

/**
 * Offline autocomplete: prefix-match headwords/alternates from the downloaded
 * dictionary. Used by the dictionary search bar when Offline Mode blocks the
 * server autocomplete endpoint.
 */
export async function autocompleteOffline(
  l2: string,
  query: string,
  limit = 20,
): Promise<DictionaryEntry[]> {
  const like = `${query}%`;
  const qLower = query.toLowerCase();
  const qNorm = qLower.replace(/\s/g, '');
  const table = dictTableName(l2);

  let l2Db: SQLite.SQLiteDatabase | null = null;
  try {
    l2Db = await openOfflineDictionaryDB(l2);
  } catch {
    l2Db = null;
  }

  // Raw row shape — ranking uses the indexed columns only, so up to 100
  // candidates can be ranked WITHOUT parsing their entry_json on the JS
  // thread (parsing is the main-thread cost of offline autocomplete).
  type AutocompleteRow = {
    head: string;
    alternate: string | null;
    pronunciation: string | null;
    definitions: string | null;
    entry_json: string;
  };

  const rankAndParse = (rows: AutocompleteRow[] | null): DictionaryEntry[] => {
    const ranked = (rows ?? [])
      .map((r) => {
        const head = (r.head ?? '').trim();
        const alt = (r.alternate ?? '').trim();
        const pron = (r.pronunciation ?? '').trim();
        const headL = head.toLowerCase();
        const altL = alt.toLowerCase();
        const pronNorm = pron.toLowerCase().replace(/ /g, '');
        const defsL = (r.definitions ?? '').toLowerCase();

        let rankScore: number;
        if (headL === qLower || (altL && altL === qLower)) rankScore = 0;
        else if (headL.startsWith(qLower) || (altL && altL.startsWith(qLower))) rankScore = 1;
        else if (pronNorm.startsWith(qNorm)) rankScore = 2;
        else if (qLower.length > 0 && (headL.includes(qLower) || (altL && altL.includes(qLower)))) rankScore = 3;
        else if (qNorm.length > 0 && pronNorm.includes(qNorm)) rankScore = 4;
        else if (defsL.includes(qLower)) rankScore = 5;
        else rankScore = 6;

        return { r, rankScore, headLen: head.length };
      })
      .sort((a, b) =>
        a.rankScore - b.rankScore ||
        a.headLen - b.headLen,
      )
      .slice(0, limit);
    // Only the finalists pay the entry_json parse cost.
    const out: DictionaryEntry[] = [];
    for (const { r } of ranked) {
      try {
        out.push(JSON.parse(r.entry_json) as DictionaryEntry);
      } catch {
        // Corrupt row — skip.
      }
    }
    return out;
  };

  const querySql = `SELECT head, alternate, pronunciation, definitions, entry_json FROM ${table}
    WHERE head LIKE ? COLLATE NOCASE
       OR alternate LIKE ? COLLATE NOCASE
       OR LOWER(REPLACE(pronunciation, ' ', '')) LIKE ?
       OR LOWER(definitions) LIKE ?
    LIMIT 100`;

  if (l2Db) {
    try {
      const rows = await l2Db.getAllAsync<AutocompleteRow>(querySql, [
        like,
        like,
        `%${qNorm}%`,
        `%${qLower}%`,
      ]);
      if (rows.length > 0) {
        const ranked = rankAndParse(rows);
        log('[DictDB] ✅ offline autocomplete hit — l2:', l2, 'query:', query, 'rows:', ranked.length);
        return await applyOfflineBands(l2, ranked);
      }
    } catch (e) {
      logwarn('[DictDB] ❌ offline autocomplete failed — l2:', l2, 'query:', query, 'error:', (e as Error)?.message ?? e);
    }
  }

  let db: SQLite.SQLiteDatabase;
  try {
    db = await openDictionaryDB();
  } catch (e) {
    logwarn('[DictDB] autocomplete skipped — the central DB is unavailable — l2:', l2, 'error:', (e as Error)?.message ?? e);
    return [];
  }
  try {
    const rows = await db.getAllAsync<AutocompleteRow>(querySql, [
      like,
      like,
      `%${qNorm}%`,
      `%${qLower}%`,
    ]);
    return await applyOfflineBands(l2, rankAndParse(rows));
  } catch (e) {
    const msg = (e as Error)?.message ?? String(e);
    if (msg.includes('no such table')) {
      log('[DictDB] legacy autocomplete skipped — no legacy table for l2:', l2);
    } else {
      logwarn('[DictDB] ❌ legacy offline autocomplete failed — l2:', l2, 'query:', query, 'error:', msg);
    }
    return [];
  }
}

/**
 * Fetch one entry by its raw scoped ID from the offline dictionary. Used by
 * the word detail page so deep links and suggestion taps work offline.
 */
/**
 * Entries whose headword contains `char` — the source of plausible reading
 * confounders for the offline pronunciation test (SPEC-066 § "Offline test
 * generation"): 一番's いちばん can be confounded with another 一 word's reading.
 *
 * `instr()` cannot use the head index, so this is a bounded scan: the caller
 * asks for a small limit, and the query is only issued for the characters of the
 * word under test.
 */
export async function lookupEntriesSharingChar(
  l2: string,
  char: string,
  limit = 80,
): Promise<DictionaryEntry[]> {
  const table = dictTableName(l2);
  if (!char) return [];
  const query = async (db: SQLite.SQLiteDatabase) => {
    // `instr` cannot use the head index, so this is a bounded scan (the caller
    // keeps `limit` small and stops asking once it has enough readings).
    const rows = await db.getAllAsync<{ entry_json: string }>(
      `SELECT entry_json FROM ${table} WHERE instr(head, ?) > 0 LIMIT ?`,
      [char, limit],
    );
    const out: DictionaryEntry[] = [];
    for (const row of rows) {
      try {
        out.push(JSON.parse(row.entry_json) as DictionaryEntry);
      } catch {
        // Corrupt row — skip.
      }
    }
    return out;
  };

  let l2Db: SQLite.SQLiteDatabase | null = null;
  try {
    l2Db = await openOfflineDictionaryDB(l2);
  } catch {
    l2Db = null;
  }
  if (l2Db) {
    try {
      const entries = await query(l2Db);
      log('[DictDB] head-char rows — l2:', l2, 'char:', char, 'rows:', entries.length);
      return await applyOfflineBands(l2, entries);
    } catch (e) {
      logwarn('[DictDB] head-char lookup failed — l2:', l2, 'char:', char, 'error:', (e as Error)?.message ?? e);
    }
  }
  return [];
}

/**
 * Bounded exact-ID batch for metadata-only Saved Words filtering. Each
 * downloaded store is queried once; callers validate the saved identity.
 * Preserve the normal offline-band overlay and avoid per-entry SQLite IO.
 */
export async function getOfflineEntriesById(l2: string, ids: readonly string[]): Promise<DictionaryEntry[]> {
  const remaining = new Set(ids);
  const entries: DictionaryEntry[] = [];
  if (!remaining.size) return entries;
  const table = dictTableName(l2);
  const collect = async (db: SQLite.SQLiteDatabase) => {
    if (!remaining.size) return;
    const keys = [...remaining];
    const rows = await db.getAllAsync<{ id: string; entry_json: string }>(
      `SELECT id, entry_json FROM ${table} WHERE id IN (${keys.map(() => '?').join(',')})`, keys,
    );
    for (const row of rows) {
      try {
        const entry = JSON.parse(row.entry_json) as DictionaryEntry;
        if (entry && typeof entry.id === 'string') {
          entries.push(entry);
          remaining.delete(String(row.id));
        }
      } catch { /* corrupt entry stays unresolved */ }
    }
  };
  try {
    const db = await openOfflineDictionaryDB(l2);
    if (db) await collect(db);
  } catch { /* legacy store may still have entry */ }
  if (remaining.size) {
    try {
      const db = await openDictionaryDB();
      if (await hasLegacyDictTable(db, l2)) await collect(db);
    } catch { /* unavailable metadata, not a fabricated Unknown level */ }
  }
  return entries.length ? applyOfflineBands(l2, entries) : entries;
}

/** Installed data and band version, not an assertion that the installed
 * data is the latest online catalogue. Missing sidecar has its own version
 * token; installing one invalidates partial offline metadata. */
type MetadataDictionarySource = 'file' | 'legacy';

/** A cold metadata lookup must not trigger the rich display DB's definition
 * column backfill. Reuse an already-open rich handle, otherwise use an
 * independent short-lived connection to the existing file. */
async function withMetadataDictionary<T>(
  l2: string, source: MetadataDictionarySource, run: (db: SQLite.SQLiteDatabase) => Promise<T>,
): Promise<T | null> {
  if (source === 'legacy') {
    const db = await openDictionaryDB();
    return await hasLegacyDictTable(db, l2) ? run(db) : null;
  }
  if (!dictionaryDbFile(l2).exists) return null;
  const cached = l2DbCache.get(l2);
  if (cached) return run(cached);
  const db = await SQLite.openDatabaseAsync(dictionaryDbFileName(l2), { useNewConnection: true }, DICTIONARIES_DIR_PATH);
  try { return await run(db); }
  finally { await db.closeAsync().catch(() => undefined); }
}

async function getOfflineMetadataStamp(l2: string): Promise<{ version: string; band: string | null; source: MetadataDictionarySource } | null> {
  const readVersion = (db: SQLite.SQLiteDatabase) => db.getFirstAsync<{version:string}>(
    'SELECT version FROM dict_meta WHERE l2 = ?', [l2]);
  let source: MetadataDictionarySource = 'file';
  let dict = await withMetadataDictionary(l2, source, readVersion).catch(() => null);
  if (!dict?.version) {
    // If a newer file is present but invalid/unversioned, do not classify
    // exact misses from a stale legacy store.
    if (dictionaryDbFile(l2).exists) return null;
    source = 'legacy';
    dict = await withMetadataDictionary(l2, source, readVersion).catch(() => null);
  }
  if (!dict?.version) return null;
  const sidecar = await getBandSidecarMeta(l2);
  const band = sidecar?.version ?? null;
  return { version: JSON.stringify(['offline-metadata-v1', source, dict.version, band]), band, source };
}

export async function getOfflineSavedWordMetadataVersion(l2: string): Promise<string | null> {
  try { return (await getOfflineMetadataStamp(l2))?.version ?? null; } catch { return null; }
}

interface MetadataCandidate { id: string; forms: readonly string[] }

/** SQLite JSON projection; never transfer or parse full definition JSON into
 * JS for excluded cards. Exact ID validation is identical to the display path.
 * A corrupt record is unresolved; absent POS/levels in a valid exact record
 * are known absent only when their source is trustworthy. */
export async function getOfflineSavedWordFilterMetadata(
  l2: string,
  candidates: readonly MetadataCandidate[],
  expectedVersion: string,
): Promise<Record<string, SavedWordFilterMetadata>> {
  const output: Record<string, SavedWordFilterMetadata> = Object.create(null);
  const stamp = await getOfflineMetadataStamp(l2).catch(() => null);
  if (!stamp || stamp.version !== expectedVersion || candidates.length > 512) return output;
  const remaining = new Set(candidates.flatMap(candidate => [candidate.id, decomposeWordId(candidate.id, l2)?.id ?? candidate.id]));
  const byId = new Map<string, OfflineMetadataBandEntry>();
  const table = dictTableName(l2);
  const collect = async (db: SQLite.SQLiteDatabase) => {
    const keys = [...remaining];
    for (let i = 0; i < keys.length; i += 400) {
      const chunk = keys.slice(i, i + 400);
      const rows = await db.getAllAsync<{
        row_id: string; entry_id: string; head: string; dictionary_id: string;
        pos: unknown; levels_json: string | null; level_basis: string | null;
      }>(
        `SELECT id AS row_id,
                 json_extract(entry_json, '$.id') AS entry_id,
                 json_extract(entry_json, '$.head') AS head,
                 json_extract(entry_json, '$.dictionary.id') AS dictionary_id,
                 json_extract(entry_json, '$.part_of_speech') AS pos,
                 json_extract(entry_json, '$.levels') AS levels_json,
                 json_extract(entry_json, '$.levelBasis') AS level_basis
          FROM ${table}
          WHERE id IN (${chunk.map(() => '?').join(',')}) AND json_valid(entry_json)`, chunk,
      );
      for (const row of rows ?? []) {
        if (typeof row.entry_id !== 'string' || typeof row.head !== 'string' ||
            typeof row.dictionary_id !== 'string' || !isSameEntryId(String(row.row_id), row.entry_id, l2)) continue;
        const metadata: SavedWordFilterMetadata = {};
        if (row.pos === null || typeof row.pos === 'string') metadata.part_of_speech = row.pos as string | null;
        else metadata.posAvailable = false;
        try {
          const levels: unknown = row.levels_json === null ? [] : JSON.parse(row.levels_json);
          if (!Array.isArray(levels) || levels.some(level => !level || typeof level !== 'object' ||
              typeof level.scale !== 'string' || (typeof level.value !== 'string' && typeof level.value !== 'number'))) throw new Error('invalid levels');
          metadata.levels = levels as DictionaryEntry['levels'];
        } catch { metadata.levelAvailable = false; }
        byId.set(String(row.row_id), { id: row.entry_id, head: row.head, metadata, levelBasis: row.level_basis });
        remaining.delete(String(row.row_id));
      }
    }
  };
  // Never mix entries from a legacy dictionary with a newer installed file
  // under one version token; exact misses stay unavailable.
  try { await withMetadataDictionary(l2, stamp.source, collect); } catch { /* unresolved */ }
  await applyOfflineMetadataBands(l2, [...byId.values()], stamp.band);
  if (await getOfflineSavedWordMetadataVersion(l2) !== expectedVersion) return output;
  for (const candidate of candidates) {
    const match = byId.get(candidate.id) ?? byId.get(decomposeWordId(candidate.id, l2)?.id ?? candidate.id);
    if (match && isSameEntryId(candidate.id, match.id, l2)) output[candidate.id] = match.metadata;
  }
  return output;
}

export async function getOfflineEntryById(
  l2: string,
  entryId: string,
): Promise<DictionaryEntry | null> {
  const table = dictTableName(l2);

  let l2Db: SQLite.SQLiteDatabase | null = null;
  try {
    l2Db = await openOfflineDictionaryDB(l2);
  } catch {
    l2Db = null;
  }

  const query = async (db: SQLite.SQLiteDatabase) => {
    const row = await db.getFirstAsync<{ entry_json: string }>(
      `SELECT entry_json FROM ${table} WHERE id = ?`,
      [entryId],
    );
    return row ? (JSON.parse(row.entry_json) as DictionaryEntry) : null;
  };

  if (l2Db) {
    try {
      const entry = await query(l2Db);
      if (entry) {
        log('[DictDB] ✅ offline entry hit — l2:', l2, 'entryId:', entryId, 'head:', entry.head);
        const [decorated] = await applyOfflineBands(l2, [entry]);
        return decorated ?? entry;
      }
    } catch (e) {
      logwarn('[DictDB] ❌ offline entry lookup failed — l2:', l2, 'entryId:', entryId, 'error:', (e as Error)?.message ?? e);
    }
  }

  try {
    const db = await openDictionaryDB();
    if (!(await hasLegacyDictTable(db, l2))) {
      log('[DictDB] legacy entry lookup skipped — no legacy table for l2:', l2);
      return null;
    }
    const legacyEntry = await query(db);
    if (!legacyEntry) return null;
    const [decorated] = await applyOfflineBands(l2, [legacyEntry]);
    return decorated ?? legacyEntry;
  } catch (e) {
    logwarn('[DictDB] ❌ legacy offline entry lookup failed — l2:', l2, 'entryId:', entryId, 'error:', (e as Error)?.message ?? e);
    return null;
  }
}

// ── LLM cache ─────────────────────────────────

/**
 * Check the LLM cache for a previously generated entry.
 * Returns DictionaryEntry[] or null if not cached.
 */
export async function lookupLLMCache(
  db: SQLite.SQLiteDatabase,
  text: string,
  l1: string,
  l2: string,
): Promise<DictionaryEntry[] | null> {
  try {
    const row = await db.getFirstAsync<{ entry_json: string }>(
      'SELECT entry_json FROM llm_cache WHERE text = ? AND l1 = ? AND l2 = ?',
      [text, l1, l2],
    );
    if (!row) return null;
    return JSON.parse(row.entry_json) as DictionaryEntry[];
  } catch {
    return null;
  }
}

/**
 * Store an LLM-generated lookup result in the local cache.
 */
export async function storeLLMCacheEntry(
  db: SQLite.SQLiteDatabase,
  text: string,
  l1: string,
  l2: string,
  entries: DictionaryEntry[],
): Promise<void> {
  try {
    await db.runAsync(
      'INSERT OR REPLACE INTO llm_cache (text, l1, l2, entry_json) VALUES (?, ?, ?, ?)',
      [text, l1, l2, JSON.stringify(entries)],
    );
  } catch {
    // Non-fatal — LLM cache is best-effort
  }
}

// ── Bulk insert (download) ────────────────────

/** A pre-serialized dictionary row ready for direct SQLite insertion. */
export interface BulkEntryRow {
  id: string;
  head: string;
  alternate: string | null;
  pronunciation: string | null;
  entry_json: string;
}

/**
 * Drop and recreate the dict_{l2} table before a fresh download.
 *
 * This avoids `INSERT OR REPLACE` overhead and guarantees a clean table even
 * if a previous download crashed or was cancelled.
 */
export async function resetDictTable(
  db: SQLite.SQLiteDatabase,
  l2: string,
): Promise<void> {
  const table = dictTableName(l2);
  await db.execAsync(`DROP TABLE IF EXISTS ${table}`);
  // Deliberately no indexes here — they are created by finishBulkInsert().
  await ensureDictTable(db, l2);
}

/**
 * Start a streaming bulk-insert session for a fresh dictionary download.
 *
 * Drops/recreates the table without lookup indexes, then opens one transaction
 * for the entire download. Every insertBatch call joins this transaction, so
 * the app commits once and checkpoints the WAL once instead of paying that
 * cost after every 500-row batch.
 *
 * Must be paired with finishBulkInsert() on success or abortBulkInsert() on
 * failure.
 */
export async function beginBulkInsert(
  db: SQLite.SQLiteDatabase,
  l2: string,
): Promise<void> {
  await resetDictTable(db, l2);
  await db.execAsync('BEGIN IMMEDIATE');
}

/**
 * Insert one parsed batch inside the active bulk-insert transaction.
 */
export async function insertBulkBatch(
  db: SQLite.SQLiteDatabase,
  l2: string,
  entries: BulkEntryRow[],
  onProgress?: (pct: number) => void,
): Promise<void> {
  const table = dictTableName(l2);
  // Build the multi-row INSERT in one JS pass, then measure the two phases
  // separately so a slow download can be attributed to string building vs.
  // the native SQLite call.
  const buildStart = Date.now();
  const values = entries
    .map((r) => `('${esc(r.id)}','${esc(r.head)}',${escOrNull(r.alternate)},${escOrNull(r.pronunciation)},'${esc(r.entry_json)}')`)
    .join(',');
  const buildMs = Date.now() - buildStart;

  const txStart = Date.now();
  await db.execAsync(
    `INSERT OR REPLACE INTO ${table} (id, head, alternate, pronunciation, entry_json) VALUES ${values}`
  );
  const txMs = Date.now() - txStart;

  const avgEntryBytes = entries.length
    ? Math.round(entries.reduce((sum, r) => sum + r.entry_json.length, 0) / entries.length)
    : 0;
  log('[DictDB] batch — l2:', l2, 'rows:', entries.length,
    'avg entry_json:', avgEntryBytes, 'bytes',
    '— sql build:', buildMs, 'ms — exec:', txMs, 'ms');

  if (onProgress) {
    onProgress(100);
  }
}

/**
 * Commit the bulk-insert transaction, build the lookup indexes, and flush the
 * WAL once. Call this only after every batch has been inserted.
 */
export async function finishBulkInsert(
  db: SQLite.SQLiteDatabase,
  l2: string,
): Promise<void> {
  const commitStart = Date.now();
  await db.execAsync('COMMIT');
  log('[DictDB] ✅ bulk insert committed — l2:', l2, '— commit took', Date.now() - commitStart, 'ms');

  const idxStart = Date.now();
  await createDictIndexes(db, l2);
  log('[DictDB] 🧱 lookup indexes created — l2:', l2, '— took', Date.now() - idxStart, 'ms');

  const ckStart = Date.now();
  await db.execAsync('PRAGMA wal_checkpoint(TRUNCATE)');
  log('[DictDB] 🧹 WAL checkpoint done — l2:', l2, '— took', Date.now() - ckStart, 'ms');
}

/**
 * Roll back an in-progress bulk insert. Safe to call when no transaction is
 * open (e.g. the COMMIT already succeeded and index creation failed).
 */
export async function abortBulkInsert(db: SQLite.SQLiteDatabase): Promise<void> {
  try {
    await db.execAsync('ROLLBACK');
  } catch {
    // No open transaction — nothing to roll back.
  }
}

// ── Dictionary metadata ───────────────────────

/**
 * Record download completion in the metadata table.
 */
export async function saveDictMeta(
  db: SQLite.SQLiteDatabase,
  meta: DictMeta,
): Promise<void> {
  await withDictionaryDbWrite(() =>
    db.runAsync(
      `INSERT OR REPLACE INTO dict_meta (l2, downloaded_at, entry_count, size_bytes, version)
       VALUES (?, ?, ?, ?, ?)`,
      [meta.l2, meta.downloaded_at, meta.entry_count, meta.size_bytes, meta.version],
    ),
  );
}

/**
 * Get download metadata for one language, or null if not downloaded.
 */
export async function getDictMeta(
  db: SQLite.SQLiteDatabase,
  l2: string,
): Promise<DictMeta | null> {
  try {
    const row = await db.getFirstAsync<DictMeta>(
      'SELECT l2, downloaded_at, entry_count, size_bytes, version FROM dict_meta WHERE l2 = ?',
      [l2],
    );
    return row ?? null;
  } catch {
    return null;
  }
}

/**
 * Get download metadata for all downloaded languages.
 */
export async function getAllDictMeta(
  db: SQLite.SQLiteDatabase,
): Promise<DictMeta[]> {
  try {
    return await db.getAllAsync<DictMeta>(
      'SELECT l2, downloaded_at, entry_count, size_bytes, version FROM dict_meta ORDER BY l2',
    );
  } catch {
    return [];
  }
}

// ── Band sidecar metadata (SPEC-137) ─────────

function bandMetaFromRow(row: StoredBandMeta): StoredBandMeta {
  return {
    ...row,
    hasBands: !!row.hasBands,
    hasHsk: !!row.hasHsk,
  };
}

/** Record the installed band sidecar version for a language. */
export async function saveBandMeta(
  db: SQLite.SQLiteDatabase,
  meta: StoredBandMeta,
): Promise<void> {
  await withDictionaryDbWrite(() =>
    db.runAsync(
      `INSERT OR REPLACE INTO band_meta
       (l2, downloaded_at, band_version, ladder_version, has_bands, has_hsk, band_entries, size_bytes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        meta.l2,
        meta.downloaded_at,
        meta.version,
        meta.ladder,
        meta.hasBands ? 1 : 0,
        meta.hasHsk ? 1 : 0,
        meta.bandEntries,
        meta.bytes,
      ],
    ),
  );
}

/** Read the recorded band sidecar metadata for one language. */
export async function getBandMeta(
  db: SQLite.SQLiteDatabase,
  l2: string,
): Promise<StoredBandMeta | null> {
  try {
    const row = await db.getFirstAsync<StoredBandMeta>(
      `SELECT l2, downloaded_at, band_version AS version, ladder_version AS ladder,
              has_bands AS hasBands, has_hsk AS hasHsk, band_entries AS bandEntries,
              size_bytes AS bytes
       FROM band_meta WHERE l2 = ?`,
      [l2],
    );
    return row ? bandMetaFromRow(row) : null;
  } catch {
    return null;
  }
}

/** Recorded band sidecar metadata for every language that has one. */
export async function getAllBandMeta(
  db: SQLite.SQLiteDatabase,
): Promise<StoredBandMeta[]> {
  try {
    const rows = await db.getAllAsync<StoredBandMeta>(
      `SELECT l2, downloaded_at, band_version AS version, ladder_version AS ladder,
              has_bands AS hasBands, has_hsk AS hasHsk, band_entries AS bandEntries,
              size_bytes AS bytes
       FROM band_meta ORDER BY l2`,
    );
    return (rows ?? []).map(bandMetaFromRow);
  } catch {
    return [];
  }
}

/** Drop the recorded band sidecar metadata for one language. */
export async function deleteBandMeta(
  db: SQLite.SQLiteDatabase,
  l2: string,
): Promise<void> {
  try {
    await db.runAsync('DELETE FROM band_meta WHERE l2 = ?', [l2]);
  } catch {
    /* band_meta may not exist in a very old database */
  }
}

// ── Delete ────────────────────────────────────

/**
 * Delete the offline dictionary for a language.
 * Drops the dict_{l2} table and removes metadata.
 */
export async function deleteDictionary(
  db: SQLite.SQLiteDatabase,
  l2: string,
): Promise<void> {
  await withDictionaryDbWrite(() => deleteDictionaryUnlocked(db, l2));
}

async function deleteDictionaryUnlocked(
  db: SQLite.SQLiteDatabase,
  l2: string,
): Promise<void> {
  await closeOfflineDictionaryDB(l2);
  const file = dictionaryDbFile(l2);
  if (file.exists) {
    file.delete();
    log('[DictDB] 🗑 deleted precompiled dictionary file — l2:', l2);
  }
  const table = dictTableName(l2);
  try {
    await db.execAsync(`DROP TABLE IF EXISTS ${table}`);
    // Flush WAL to recover space and prevent slowdown on re-download
    log('[DictDB] 🧹 WAL checkpoint after DROP — l2:', l2);
    await db.execAsync('PRAGMA wal_checkpoint(TRUNCATE)');
    log('[DictDB] ✅ WAL checkpoint done — l2:', l2);
  } catch {
    // Table may not exist — that's fine
  }
  try {
    await db.runAsync('DELETE FROM dict_meta WHERE l2 = ?', [l2]);
  } catch {
    // dict_meta may not exist if orphan cleanup dropped it
  }
  // SPEC-137: the band sidecar is part of the downloaded language; delete it
  // with the dictionary so a re-download cannot leave a newer sidecar behind.
  await deleteBandSidecar(l2);
  try {
    await db.runAsync('DELETE FROM band_meta WHERE l2 = ?', [l2]);
  } catch {
    // band_meta may not exist in an old database
  }
  await shrinkDictionaryDB(db);
}

/**
 * Delete ALL offline dictionaries and LLM cache.
 */
export async function deleteAllDictionaries(
  db: SQLite.SQLiteDatabase,
): Promise<void> {
  await withDictionaryDbWrite(() => deleteAllDictionariesUnlocked(db));
}

async function deleteAllDictionariesUnlocked(
  db: SQLite.SQLiteDatabase,
): Promise<void> {
  for (const l2 of [...l2DbCache.keys()]) {
    await closeOfflineDictionaryDB(l2);
  }
  const dir = new Directory(DICTIONARIES_DIR_URI);
  if (dir.exists) {
    for (const entry of dir.list()) {
      if (entry instanceof File && entry.name.endsWith('.db')) {
        try { entry.delete(); } catch { /* already gone */ }
      }
    }
  }

  // Drop all dict_* tables
  try {
    const tables = await db.getAllAsync<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'dict_%' AND name != 'dict_meta'",
    );
    for (const t of tables) {
      await db.execAsync(`DROP TABLE IF EXISTS ${t.name}`);
    }
  } catch {
    // Best-effort cleanup
  }

  // Clear shared tables
  await db.execAsync('DELETE FROM llm_cache');
  await db.execAsync('DELETE FROM dict_meta');
  await deleteAllBandSidecars();
  try { await db.execAsync('DELETE FROM band_meta'); } catch { /* old database */ }
  // Flush WAL to recover space
  log('[DictDB] 🧹 WAL checkpoint after delete-all');
  try { await db.execAsync('PRAGMA wal_checkpoint(TRUNCATE)'); } catch {}
  log('[DictDB] ✅ WAL checkpoint done');
  await shrinkDictionaryDB(db);
}

// ── Storage usage ─────────────────────────────

/**
 * Estimate the total storage used by offline dictionaries (in bytes).
 * Uses SQLite's page-count heuristics — approximate but fast.
 */
export async function getStorageUsage(
  db: SQLite.SQLiteDatabase,
): Promise<{ usedBytes: number }> {
  try {
    // Sum page_count * page_size for all dict_* tables
    const rows = await db.getAllAsync<{ pgsize: number; total_pages: number }>(`
      SELECT
        (SELECT page_size FROM pragma_page_size()) AS pgsize,
        SUM(pager_stats.npage) AS total_pages
      FROM pragma_database_list
      LEFT JOIN pragma_pager_stats AS pager_stats ON pager_stats.name = 'main'
    `);
    // Fallback: if pragma fails, estimate from sqlite_master
    if (!rows || rows.length === 0) {
      let usedBytes = 0;
      const dir = new Directory(DICTIONARIES_DIR_URI);
      if (dir.exists) {
        for (const entry of dir.list()) {
          if (entry instanceof File && entry.name.endsWith('.db')) {
            usedBytes += entry.size;
          }
        }
      }
      return { usedBytes };
    }
    const r = rows[0]!;
    let usedBytes = (r.pgsize || 4096) * (r.total_pages || 0);
    const dir = new Directory(DICTIONARIES_DIR_URI);
    if (dir.exists) {
      for (const entry of dir.list()) {
        if (entry instanceof File && entry.name.endsWith('.db')) {
          usedBytes += entry.size;
        }
      }
    }
    return { usedBytes };
  } catch {
    return { usedBytes: 0 };
  }
}

/**
 * Check whether an offline dictionary exists for a language
 * (fast — just checks dict_meta, doesn't scan the table).
 */
export async function hasOfflineDictionary(
  db: SQLite.SQLiteDatabase,
  l2: string,
): Promise<boolean> {
  const meta = await getDictMeta(db, l2);
  return meta !== null && meta.entry_count > 0;
}

/**
 * Check whether a language is downloaded, preferring the per-language
 * precompiled file and falling back to the legacy central table.
 */
export async function hasOfflineDictionaryByL2(l2: string): Promise<boolean> {
  if (dictionaryDbFile(l2).exists) return true;
  const db = await openDictionaryDB();
  return hasOfflineDictionary(db, l2);
}

/** Entry count for a language from either the file's dict_meta or central DB. */
export async function getDownloadedCountByL2(l2: string): Promise<number> {
  const meta = await getDictMetaForL2(l2);
  return meta?.entry_count ?? 0;
}
