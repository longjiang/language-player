/**
 * Offline band sidecar (SPEC-137).
 *
 * A downloaded dictionary bakes word levels at export time and never
 * refreshes them. The sidecar is the small, independently versioned artifact
 * that carries the current bands: `band_entry` (badge per dictionary entry id),
` * `band_word` (CEFR Word List rows) and, for `zh`/`lzh`, the two HSK syllabi.
 *
 * This module owns the sidecar file lifecycle (download/install/open/delete)
 * and the overlay that replaces a stale level on an offline entry before the
 * UI renders it. Offline lookup stays first in the tier order; the overlay is
 * what makes that first tier current.
 *
 * The sidecar never affects a `curriculum` level (HSK CEDICT / Open Russian):
 * those come from the dictionary rows and are version-stable.
 */

import { Directory, File, Paths } from 'expo-file-system';
import * as SQLite from 'expo-sqlite';
import type { DictionaryEntry, ProficiencyLevel, SavedWordFilterMetadata } from '@langplayer/shared';
import { SCALES } from '@langplayer/shared';
import { PYTHON_API_URL } from '@/lib/api-url';
import { bandSidecarLogger } from '@/lib/logger';

/** Per-language precompiled dictionary files live in Documents/dictionaries. */
const DICTIONARIES_DIR_URI = `${Paths.document.uri}dictionaries`;
const DICTIONARIES_DIR_PATH = DICTIONARIES_DIR_URI.replace(/^file:\/\//, '');

/** DB variable-count guard: stay below SQLite's default 999 parameters. */
const ID_CHUNK_SIZE = 400;

/** Sidecar metadata as stored in the central `band_meta` table. */
export interface StoredBandMeta extends BandSidecarMeta {
  downloaded_at: string;
}

export interface BandSidecarMeta {
  l2: string;
  /** Opaque equality token computed by the server from tracked band inputs. */
  version: string;
  ladder: string;
  /** False for languages with no frequency bands; the snapshot level is kept. */
  hasBands: boolean;
  /** True for `zh`/`lzh`: both HSK syllabi are in this file. */
  hasHsk: boolean;
  bandEntries: number;
  bytes: number;
}

const { log, logwarn } = bandSidecarLogger;

interface BandRow {
  band: number;
  source: string;
}

const handles = new Map<string, SQLite.SQLiteDatabase>();
const openPromises = new Map<string, Promise<SQLite.SQLiteDatabase | null>>();
const metaCache = new Map<string, BandSidecarMeta | null>();

function ensureDictionariesDir(): void {
  const dir = new Directory(DICTIONARIES_DIR_URI);
  dir.create({ intermediates: true, idempotent: true });
}

export function bandSidecarFileName(l2: string): string {
  return `bands_${l2.replace(/-/g, '_')}.db`;
}

export function bandSidecarFile(l2: string): File {
  return new File(DICTIONARIES_DIR_URI, bandSidecarFileName(l2));
}

export function hasBandSidecar(l2: string): boolean {
  try {
    return bandSidecarFile(l2).exists;
  } catch {
    return false;
  }
}

export async function closeBandSidecar(l2: string): Promise<void> {
  const db = handles.get(l2);
  handles.delete(l2);
  metaCache.delete(l2);
  if (db) {
    try {
      await db.closeAsync();
    } catch {
      /* already closed */
    }
  }
}

export async function deleteBandSidecar(l2: string): Promise<void> {
  await closeBandSidecar(l2);
  try {
    const file = bandSidecarFile(l2);
    if (file.exists) file.delete();
    for (const suffix of ['-wal', '-shm']) {
      const sidecar = new File(DICTIONARIES_DIR_URI, `${bandSidecarFileName(l2)}${suffix}`);
      if (sidecar.exists) sidecar.delete();
    }
  } catch (e) {
    logwarn('[BandSidecar] sidecar delete failed — l2:', l2, (e as Error)?.message ?? e);
  }
}

/** Delete every installed band sidecar (used by "delete all dictionaries"). */
export async function deleteAllBandSidecars(): Promise<void> {
  for (const l2 of [...handles.keys()]) {
    await closeBandSidecar(l2);
  }
  metaCache.clear();
  try {
    const dir = new Directory(DICTIONARIES_DIR_URI);
    if (!dir.exists) return;
    for (const entry of dir.list()) {
      if (entry instanceof File && entry.name.startsWith('bands_') && entry.name.endsWith('.db')) {
        try { entry.delete(); } catch { /* already gone */ }
      }
    }
  } catch (e) {
    logwarn('[BandSidecar] delete-all failed:', (e as Error)?.message ?? e);
  }
}

function readMetaRow(
  db: SQLite.SQLiteDatabase,
  l2: string,
): Promise<BandSidecarMeta | null> {
  return db
    .getFirstAsync<{
      ladder_version: string;
      band_version: string;
      has_bands: number;
      banded_entries: number;
    }>(
      'SELECT ladder_version, band_version, has_bands, banded_entries FROM band_meta WHERE l2 = ?',
      [l2],
    )
    .then((row) =>
      row
        ? {
            l2,
            version: row.band_version,
            ladder: row.ladder_version,
            hasBands: row.has_bands === 1,
            hasHsk: false,
            bandEntries: row.banded_entries,
            bytes: 0,
          }
        : null,
    );
}

async function sidecarHasHsk(db: SQLite.SQLiteDatabase): Promise<boolean> {
  try {
    const row = await db.getFirstAsync<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM hsk_meta',
    );
    return (row?.cnt ?? 0) > 0;
  } catch {
    return false;
  }
}

/** Open (or reuse) the per-language sidecar DB; null when not installed. */
export async function openBandSidecarDB(
  l2: string,
): Promise<SQLite.SQLiteDatabase | null> {
  const cached = handles.get(l2);
  if (cached) return cached;
  const pending = openPromises.get(l2);
  if (pending) return pending;

  const opening = (async (): Promise<SQLite.SQLiteDatabase | null> => {
    const file = bandSidecarFile(l2);
    if (!file.exists) {
      metaCache.set(l2, null);
      return null;
    }
    let db: SQLite.SQLiteDatabase | null = null;
    try {
      db = await SQLite.openDatabaseAsync(
        bandSidecarFileName(l2),
        {},
        DICTIONARIES_DIR_PATH,
      );
      const meta = await readMetaRow(db, l2);
      if (!meta) {
        await db.closeAsync().catch(() => undefined);
        metaCache.set(l2, null);
        return null;
      }
      meta.hasHsk = await sidecarHasHsk(db);
      meta.bytes = file.size ?? 0;
      metaCache.set(l2, meta);
      handles.set(l2, db);
      log('[BandSidecar] opened — l2:', l2, 'version:', meta.version, 'hasBands:', meta.hasBands, 'hasHsk:', meta.hasHsk);
      return db;
    } catch (e) {
      logwarn('[BandSidecar] open failed — l2:', l2, (e as Error)?.message ?? e);
      try { await db?.closeAsync(); } catch { /* already closed */ }
      metaCache.set(l2, null);
      return null;
    }
  })();

  openPromises.set(l2, opening);
  try {
    return await opening;
  } finally {
    openPromises.delete(l2);
  }
}

export async function getBandSidecarMeta(
  l2: string,
): Promise<BandSidecarMeta | null> {
  if (metaCache.has(l2)) return metaCache.get(l2) ?? null;
  await openBandSidecarDB(l2);
  return metaCache.get(l2) ?? null;
}

async function fetchRows(
  db: SQLite.SQLiteDatabase,
  table: 'band_entry' | 'band_word',
  keyColumn: 'entry_id' | 'head_key',
  keys: string[],
): Promise<Map<string, BandRow>> {
  const out = new Map<string, BandRow>();
  for (let start = 0; start < keys.length; start += ID_CHUNK_SIZE) {
    const chunk = keys.slice(start, start + ID_CHUNK_SIZE);
    if (chunk.length === 0) continue;
    const placeholders = chunk.map(() => '?').join(',');
    const rows = await db.getAllAsync<{
      key: string;
      band: number;
      source: string;
    }>(
      `SELECT ${keyColumn} AS key, band, source FROM ${table} WHERE ${keyColumn} IN (${placeholders}) ORDER BY band`,
      chunk,
    );
    for (const row of rows ?? []) {
      // ORDER BY band: a lowercased head can repeat across case variants; the
      // server collapse keeps the easiest band, so keep the first (lowest).
      if (!out.has(row.key)) out.set(row.key, { band: row.band, source: row.source });
    }
  }
  return out;
}

function clearLevel(entry: DictionaryEntry): void {
  entry.frequencyLevel = null;
  entry.levelBasis = null;
  entry.levels = null;
}

function applyBand(
  entry: DictionaryEntry,
  row: BandRow,
): void {
  const label = SCALES.cefr.labels[row.band] ?? String(row.band);
  const level: ProficiencyLevel<'cefr'> = {
    scale: 'cefr',
    value: label,
    numeric: row.band,
    basis: 'provisional',
    source: row.source,
  };
  entry.frequencyLevel = row.band;
  entry.levelBasis = 'provisional';
  entry.levels = [level];
}

/**
 * Replace stale/absent levels on offline entries with the current band.
 *
 * Applied by the offline read helpers before the UI sees an entry, so offline
 * lookup keeps its place ahead of the online tier (SPEC-013) without showing a
 * frozen badge. Never throws: a broken sidecar must not break lookup.
 */
export async function applyOfflineBands(
  l2: string,
  entries: DictionaryEntry[] | null | undefined,
): Promise<DictionaryEntry[]> {
  const list = entries ?? [];
  if (list.length === 0) return list;
  try {
    const db = await openBandSidecarDB(l2);
    const meta = metaCache.get(l2);
    if (!db || !meta?.hasBands) return list;

    // Never touch a curriculum placement: HSK levels come from the dictionary
    // rows (`levelBasis: 'curriculum'` on new payloads, a non-CEFR scale on
    // older ones) and Open Russian CEFR levels are curriculum too. The
    // frequency overlay only owns `provisional` data.
    const isCurriculum = (entry: DictionaryEntry): boolean =>
      entry.levelBasis === 'curriculum' ||
      (Array.isArray(entry.levels) &&
        entry.levels.some((level) => !!level && level.scale !== 'cefr'));
    const pending = list.filter((entry) => entry && !isCurriculum(entry));
    if (pending.length === 0) return list;

    const ids = [
      ...new Set(pending.map((entry) => entry.id).filter((id): id is string => !!id)),
    ];
    const heads = [
      ...new Set(
        pending
          .map((entry) => (entry.head ?? '').toLowerCase())
          .filter((head): head is string => !!head),
      ),
    ];

    const byId = await fetchRows(db, 'band_entry', 'entry_id', ids);
    // `band_entry.head_key` exists only for HSK languages (they have no
    // band_word table); everywhere else the head fallback lives in band_word.
    const byHead = meta.hasHsk
      ? await fetchRows(db, 'band_entry', 'head_key', heads)
      : await fetchRows(db, 'band_word', 'head_key', heads);

    let updated = 0;
    let cleared = 0;
    for (const entry of pending) {
      const row =
        byId.get(entry.id) ??
        byHead.get((entry.head ?? '').toLowerCase());
      if (row) {
        applyBand(entry, row);
        updated += 1;
      } else {
        clearLevel(entry);
        cleared += 1;
      }
    }
    if (updated || cleared) {
      log('[BandSidecar] overlay — l2:', l2, 'version:', meta.version, 'updated:', updated, 'cleared:', cleared);
    }
    return list;
  } catch (e) {
    logwarn('[BandSidecar] overlay failed — l2:', l2, (e as Error)?.message ?? e);
    return list;
  }
}

/** Strict metadata-only counterpart of the display overlay. A missing or
 * unreadable sidecar cannot certify an unclassified level. POS remains usable
 * because it is projected independently from an exact installed entry. */
export interface OfflineMetadataBandEntry {
  id: string;
  head: string;
  metadata: SavedWordFilterMetadata;
  levelBasis?: string | null;
}

export async function applyOfflineMetadataBands(
  l2: string,
  entries: OfflineMetadataBandEntry[],
  expectedBandVersion: string | null,
): Promise<void> {
  // Curriculum evidence belongs to the dictionary rather than frequency
  // sidecar. Missing/invalid dictionary levels were already marked unavailable.
  const pending = entries.filter(entry => entry.metadata.levelAvailable !== false &&
    entry.levelBasis !== 'curriculum' &&
    !(entry.metadata.levels ?? []).some(level => level && level.scale !== 'cefr'));
  if (!pending.length) return;
  try {
    const db = await openBandSidecarDB(l2);
    const meta = metaCache.get(l2);
    if (!db || !meta || meta.version !== expectedBandVersion) throw new Error('missing or changed band sidecar');
    if (!meta.hasBands) return;
    const ids = [...new Set(pending.map(entry => entry.id))];
    const heads = [...new Set(pending.map(entry => entry.head.toLowerCase()).filter(Boolean))];
    const byId = await fetchRows(db, 'band_entry', 'entry_id', ids);
    const byHead = meta.hasHsk
      ? await fetchRows(db, 'band_entry', 'head_key', heads)
      : await fetchRows(db, 'band_word', 'head_key', heads);
    for (const entry of pending) {
      const row = byId.get(entry.id) ?? byHead.get(entry.head.toLowerCase());
      entry.metadata.levels = row ? [{
        scale: 'cefr',
        value: SCALES.cefr.labels[row.band] ?? String(row.band),
        numeric: row.band,
        basis: 'provisional',
        source: row.source,
      }] : [];
    }
  } catch {
    for (const entry of pending) {
      entry.metadata.levelAvailable = false;
      delete entry.metadata.levels;
    }
  }
}

/** Current sidecar version advertised by the server, without downloading it. */
export async function getRemoteBandVersion(l2: string): Promise<string | null> {
  try {
    const response = await fetch(
      `${PYTHON_API_URL}/dictionary/download/bands?l2=${encodeURIComponent(l2)}`,
      { method: 'HEAD' },
    );
    if (!response.ok) return null;
    return response.headers.get('X-Band-Version');
  } catch (e) {
    logwarn(
      '[BandSidecar] HEAD check failed — l2:', l2,
      (e as Error)?.message ?? e,
    );
    return null;
  }
}

// ── Download / install ───────────────────────────────────

async function validateSidecarFile(
  fileName: string,
  l2: string,
  expectedVersion: string | null,
): Promise<BandSidecarMeta> {
  let db: SQLite.SQLiteDatabase | null = null;
  try {
    db = await SQLite.openDatabaseAsync(fileName, {}, DICTIONARIES_DIR_PATH);
    const row = await db.getFirstAsync<{
      ladder_version: string;
      band_version: string;
      has_bands: number;
      banded_entries: number;
    }>(
      'SELECT ladder_version, band_version, has_bands, banded_entries FROM band_meta WHERE l2 = ?',
      [l2],
    );
    if (!row) throw new Error('band sidecar is missing band_meta');
    if (expectedVersion && row.band_version !== expectedVersion) {
      throw new Error(
        `band sidecar version mismatch (${row.band_version} != ${expectedVersion})`,
      );
    }
    const hasHsk = await sidecarHasHsk(db);
    return {
      l2,
      version: row.band_version,
      ladder: row.ladder_version,
      hasBands: row.has_bands === 1,
      hasHsk,
      bandEntries: row.banded_entries,
      bytes: 0,
    };
  } finally {
    try { await db?.closeAsync(); } catch { /* already closed */ }
  }
}

function deleteTempSidecars(tmpName: string): void {
  for (const suffix of ['-wal', '-shm']) {
    try {
      const sidecar = new File(DICTIONARIES_DIR_URI, `${tmpName}${suffix}`);
      if (sidecar.exists) sidecar.delete();
    } catch {
      /* best effort */
    }
  }
}

/**
 * Download, validate and atomically install the current band sidecar.
 *
 * Safe to call for a language that has no bands: the server serves a valid
 * empty sidecar, which is what tells the client to keep the snapshot level.
 */
export async function downloadAndInstallBandSidecar(
  l2: string,
  signal?: AbortSignal,
): Promise<BandSidecarMeta> {
  const url = `${PYTHON_API_URL}/dictionary/download/bands?l2=${encodeURIComponent(l2)}`;
  log('[BandSidecar] downloading — l2:', l2, 'url:', url);
  const response = await fetch(url, { signal });
  if (!response.ok) {
    throw new Error(`band sidecar responded ${response.status}`);
  }
  const expectedVersion = response.headers.get('X-Band-Version');
  const compressed = new Uint8Array(await response.arrayBuffer());

  let dbBytes: Uint8Array;
  try {
    const { gunzipSync } = await import('fflate');
    dbBytes = gunzipSync(compressed);
  } catch (e) {
    logwarn('[BandSidecar] gunzip failed — l2:', l2, 'bytes:', compressed.length);
    throw e;
  }

  ensureDictionariesDir();
  await closeBandSidecar(l2);

  const finalName = bandSidecarFileName(l2);
  const tmpName = `${finalName}.tmp`;
  const tmpFile = new File(DICTIONARIES_DIR_URI, tmpName);
  if (tmpFile.exists) tmpFile.delete();

  let meta: BandSidecarMeta;
  try {
    tmpFile.write(dbBytes);
    meta = await validateSidecarFile(tmpName, l2, expectedVersion);
  } catch (e) {
    try { if (tmpFile.exists) tmpFile.delete(); } catch { /* best effort */ }
    deleteTempSidecars(tmpName);
    throw e;
  }
  deleteTempSidecars(tmpName);

  const finalFile = bandSidecarFile(l2);
  await tmpFile.move(finalFile, { overwrite: true });
  meta.bytes = finalFile.size ?? dbBytes.length;
  metaCache.set(l2, meta);
  log(
    '[BandSidecar] installed — l2:', l2,
    'version:', meta.version,
    'hasBands:', meta.hasBands,
    'hasHsk:', meta.hasHsk,
    'bytes:', meta.bytes,
  );
  return meta;
}

/** Test/repair helper: drop the cached metadata so the next read re-opens. */
export function invalidateBandSidecarMeta(l2: string): void {
  metaCache.delete(l2);
}
