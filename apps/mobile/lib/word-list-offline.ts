/**
 * Offline Word List data (SPEC-137 Phases 4–5).
 *
 * The server Word List is an index over `word_band` / the HSK rosters, which
 * is why it failed with a network error offline. The band sidecar carries the
 * same index columns, so the list can be computed on device from the downloaded
 * dictionary + sidecar:
 *
 * - CEFR languages read `band_word` (level, POS, tokens, server order).
 * - HSK languages (`zh`/`lzh`) read `hsk_word` (both syllabi carried in one
 *   sidecar) and reproduce SPEC-126's scale switch, level pills, POS
 *   categories (2025 only) and tone-less pinyin search.
 *
 * Cards are resolved from the downloaded dictionary by entry id (falling back
 * to a head lookup), so the rendered card is the same enriched entry the
 * dictionary lookup shows — with the SPEC-137 badge overlay applied.
 */

import type {
  DictionaryEntry,
  WordListFilters,
  WordListLevel,
  WordListPosGroup,
  WordListResponse,
  WordListScale,
  WordListWord,
} from '@langplayer/shared';
import { SCALES, baseLanguageCode, isHskWordListL2 } from '@langplayer/shared';
import { getBandSidecarMeta, openBandSidecarDB } from './band-sidecar';
import { getOfflineEntryById, lookupOfflineByL2 } from './dictionary-db';
import { log } from '@/lib/logger';

const CEFR_SCALES: WordListScale[] = [{ value: 'cefr', label: 'CEFR' }];
const HSK_SCALES: WordListScale[] = [
  { value: 'hsk_2025', label: 'HSK 2025' },
  { value: 'hsk_2010', label: 'HSK 2010' },
];
const CEFR_LABELS = SCALES.cefr.labels;

interface CountRow {
  key: string;
  count: number;
}

async function groupCount(
  db: import('expo-sqlite').SQLiteDatabase,
  sql: string,
  params: (string | number)[],
): Promise<Map<string, number>> {
  const rows = await db.getAllAsync<CountRow>(sql, params);
  return new Map((rows ?? []).map((row) => [String(row.key), row.count]));
}

async function resolveEntry(
  l2: string,
  entryId: string | null,
  head: string,
): Promise<DictionaryEntry | null> {
  if (entryId) {
    const byId = await getOfflineEntryById(l2, entryId).catch(() => null);
    if (byId) return byId;
  }
  const byHead = await lookupOfflineByL2(l2, head, false, true).catch(() => null);
  return byHead?.[0] ?? null;
}

function emptyResponse(
  l2: string,
  scale: WordListFilters['scale'],
  scales: WordListScale[],
  hasPos: boolean,
): WordListResponse {
  return {
    available: false,
    l2,
    scale,
    scales,
    levels: [],
    hasPos,
    posGroups: [],
    total: 0,
    offset: 0,
    limit: 0,
    words: [],
  };
}

function paging(offset: number, limit: number): { offset: number; limit: number } {
  return {
    offset: Math.max(0, offset),
    limit: Math.max(1, Math.min(limit, 200)),
  };
}

// ── CEFR (band_word) ─────────────────────────────────────

async function fetchCefrPage(
  l2: string,
  filters: WordListFilters,
  offset: number,
  limit: number,
): Promise<WordListResponse | null> {
  const meta = await getBandSidecarMeta(l2);
  if (!meta) return null;
  if (!meta.hasBands) return emptyResponse(l2, 'cefr', CEFR_SCALES, true);
  const db = await openBandSidecarDB(l2);
  if (!db) return null;

  const q = filters.q.trim().toLowerCase();
  const pos = filters.pos;
  const level = filters.level;
  const page = paging(offset, limit);

  const keywordSql = q ? 'LOWER(head) LIKE ?' : '';
  const keywordParams = q ? [`%${q}%`] : [];
  const baseParts = [keywordSql, pos ? 'pos = ?' : ''].filter(Boolean);
  const baseWhere = baseParts.length > 0 ? baseParts.join(' AND ') : '1=1';
  const baseParams = [...keywordParams, ...(pos ? [pos] : [])];

  // Bands present in the whole index (ignoring filters), like the server.
  const presentCounts = await groupCount(
    db,
    'SELECT CAST(band AS TEXT) AS key, COUNT(*) AS count FROM band_word GROUP BY band',
    [],
  );
  // Facet counts describe the other filters (SPEC-126 cross-filter rule).
  const levelCounts = await groupCount(
    db,
    `SELECT CAST(band AS TEXT) AS key, COUNT(*) AS count FROM band_word WHERE ${baseWhere} GROUP BY band`,
    baseParams,
  );
  const posWhere = [keywordSql, level ? 'CAST(band AS TEXT) = ?' : '']
    .filter(Boolean)
    .join(' AND ');
  const posParams = [...keywordParams, ...(level ? [level] : [])];
  const posFilter = [posWhere, 'pos IS NOT NULL', "pos <> ''"]
    .filter(Boolean)
    .join(' AND ');
  const posCounts = await groupCount(
    db,
    `SELECT pos AS key, COUNT(*) AS count FROM band_word WHERE ${posFilter} GROUP BY pos ORDER BY count DESC, pos ASC`,
    posParams,
  );

  const filteredWhere = [baseWhere, level ? 'CAST(band AS TEXT) = ?' : '']
    .filter(Boolean)
    .join(' AND ');
  const filteredParams = [...baseParams, ...(level ? [level] : [])];
  const totalRow = await db.getFirstAsync<{ total: number }>(
    `SELECT COUNT(*) AS total FROM band_word WHERE ${filteredWhere}`,
    filteredParams,
  );
  const total = totalRow?.total ?? 0;

  const rows = await db.getAllAsync<{
    head: string;
    entry_id: string | null;
    band: number;
    pos: string | null;
  }>(
    `SELECT head, entry_id, band, pos FROM band_word WHERE ${filteredWhere} ORDER BY ordinal LIMIT ? OFFSET ?`,
    [...filteredParams, page.limit, page.offset],
  );

  const bands = [...presentCounts.keys()]
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value))
    .sort((a, b) => a - b);
  const levels: WordListLevel[] = bands.map((band) => ({
    value: CEFR_LABELS[band] ?? String(band),
    label: CEFR_LABELS[band] ?? String(band),
    numeric: band,
    count: levelCounts.get(String(band)) ?? 0,
  }));
  const posGroups: WordListPosGroup[] = [...posCounts.entries()].map(([key, count]) => ({
    key,
    count,
  }));

  const words: WordListWord[] = [];
  for (const row of rows ?? []) {
    const entry = await resolveEntry(l2, row.entry_id, row.head);
    const label = CEFR_LABELS[row.band] ?? String(row.band);
    words.push({
      head: row.head,
      pronunciation: entry?.pronunciation ?? '',
      level: label,
      numeric: row.band,
      pos: row.pos,
      entry,
    });
  }

  log('[WordListOffline] cefr page — l2:', l2, 'total:', total, 'words:', words.length, 'level:', level, 'pos:', pos, 'q:', q);
  return {
    available: true,
    l2,
    scale: 'cefr',
    scales: CEFR_SCALES,
    levels,
    hasPos: true,
    posGroups,
    total,
    offset: page.offset,
    limit: page.limit,
    words,
  };
}

// ── HSK (hsk_word) ───────────────────────────────────────

async function fetchHskPage(
  l2: string,
  filters: WordListFilters,
  offset: number,
  limit: number,
): Promise<WordListResponse | null> {
  const meta = await getBandSidecarMeta(l2);
  if (!meta) return null;
  if (!meta.hasHsk) return emptyResponse(l2, filters.scale, HSK_SCALES, false);
  const db = await openBandSidecarDB(l2);
  if (!db) return null;

  const scale = filters.scale === 'hsk_2010' ? 'hsk_2010' : 'hsk_2025';
  const hasPos = scale === 'hsk_2025';
  const q = filters.q.trim().toLowerCase();
  const pos = filters.pos;
  const level = filters.level;
  const page = paging(offset, limit);

  // Keyword scoping mirrors SPEC-126: head, tone-less pinyin, or both. Pinyin
  // is HSK-only data, so CEFR pages never offer the field.
  const keywordParts: string[] = [];
  const keywordParams: string[] = [];
  if (q) {
    if (filters.field === 'head') {
      keywordParts.push('LOWER(head) LIKE ?');
      keywordParams.push(`%${q}%`);
    } else if (filters.field === 'pinyin') {
      keywordParts.push('pinyin_search LIKE ?');
      keywordParams.push(`%${q}%`);
    } else {
      // `search` is head + tone-less pinyin, so a query spanning the boundary
      // ("有 y") matches exactly like the server's combined haystack.
      keywordParts.push('search LIKE ?');
      keywordParams.push(`%${q}%`);
    }
  }

  const scaleParam = [scale];
  const presentRows = await db.getAllAsync<{ level: string; numeric: number }>(
    'SELECT level, MIN(numeric) AS numeric FROM hsk_word WHERE scale = ? GROUP BY level ORDER BY numeric',
    scaleParam,
  );

  const baseParts = [...keywordParts, pos && hasPos ? 'pos = ?' : ''].filter(Boolean);
  const baseWhere = `${baseParts.length > 0 ? baseParts.join(' AND ') : '1=1'} AND scale = ?`;
  const baseParams = [...keywordParams, ...(pos && hasPos ? [pos] : []), scale];

  const levelCounts = await groupCount(
    db,
    `SELECT level AS key, COUNT(*) AS count FROM hsk_word WHERE ${baseWhere} GROUP BY level`,
    baseParams,
  );
  const posWhere = `${keywordParts.length > 0 ? keywordParts.join(' AND ') : '1=1'} AND scale = ?${
    level ? ' AND level = ?' : ''
  }`;
  const posParams = [...keywordParams, scale, ...(level ? [level] : [])];
  const posCounts = hasPos
    ? await groupCount(
        db,
        `SELECT pos AS key, COUNT(*) AS count FROM hsk_word WHERE ${posWhere} AND pos IS NOT NULL AND pos <> '' GROUP BY pos ORDER BY count DESC, pos ASC`,
        posParams,
      )
    : new Map<string, number>();

  const filteredWhere = `${baseWhere}${level ? ' AND level = ?' : ''}`;
  const filteredParams = [...baseParams, ...(level ? [level] : [])];
  const totalRow = await db.getFirstAsync<{ total: number }>(
    `SELECT COUNT(*) AS total FROM hsk_word WHERE ${filteredWhere}`,
    filteredParams,
  );
  const total = totalRow?.total ?? 0;

  const rows = await db.getAllAsync<{
    head: string;
    entry_id: string;
    pinyin: string;
    level: string;
    numeric: number;
    pos: string | null;
  }>(
    `SELECT head, entry_id, pinyin, level, numeric, pos FROM hsk_word WHERE ${filteredWhere} ORDER BY ordinal LIMIT ? OFFSET ?`,
    [...filteredParams, page.limit, page.offset],
  );

  const levels: WordListLevel[] = (presentRows ?? []).map((row) => ({
    value: row.level,
    label: row.level,
    numeric: row.numeric,
    count: levelCounts.get(row.level) ?? 0,
  }));
  const posGroups: WordListPosGroup[] = [...posCounts.entries()].map(([key, count]) => ({
    key,
    count,
  }));

  const words: WordListWord[] = [];
  for (const row of rows ?? []) {
    const entry = await resolveEntry(l2, row.entry_id, row.head);
    words.push({
      head: row.head,
      pronunciation: row.pinyin,
      level: row.level,
      numeric: row.numeric,
      pos: row.pos,
      entry,
    });
  }

  log('[WordListOffline] hsk page — l2:', l2, 'scale:', scale, 'total:', total, 'words:', words.length, 'level:', level, 'pos:', pos, 'q:', q);
  return {
    available: true,
    l2,
    scale: scale as WordListFilters['scale'],
    scales: HSK_SCALES,
    levels,
    hasPos,
    posGroups,
    total,
    offset: page.offset,
    limit: page.limit,
    words,
  };
}

/**
 * One offline Word List page, or `null` when the language has no sidecar.
 *
 * Callers use `null` to fall back to the server error path: no sidecar means
 * the list cannot be assembled on device, and the screen shows the update or
 * connection state instead of a blank grid.
 */
export async function fetchOfflineWordListPage(
  l2: string,
  filters: WordListFilters,
  offset: number,
  limit: number,
): Promise<WordListResponse | null> {
  const code = baseLanguageCode(l2);
  try {
    if (isHskWordListL2(code)) {
      return await fetchHskPage(code, filters, offset, limit);
    }
    return await fetchCefrPage(code, filters, offset, limit);
  } catch (e) {
    log('[WordListOffline] failed to build a page — l2:', l2, (e as Error)?.message ?? e);
    throw e;
  }
}
