/** SPEC-158. Disposable account-scoped SQLite projection, not saved-word
 * storage or sync data. Only exact metadata, never definitions or contexts. */
import * as SQLite from 'expo-sqlite';
import type { SavedWordFilterMetadata } from '@langplayer/shared';

export interface SavedWordMetadataScope {
  owner: string;
  l2: string;
  version: string;
}
type Metadata = Record<string, SavedWordFilterMetadata>;

let database: Promise<SQLite.SQLiteDatabase> | null = null;
let queue: Promise<unknown> = Promise.resolve();
let epoch = 0;
let activeOwner: string | null = null;
const versions = new Map<string, string>();

function getDB(): Promise<SQLite.SQLiteDatabase> {
  if (!database) database = (async () => {
    const db = await SQLite.openDatabaseAsync('lp-saved-word-metadata.db');
    await db.execAsync(`
      PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS metadata (
        owner TEXT NOT NULL,
        l2 TEXT NOT NULL,
        version TEXT NOT NULL,
        word_id TEXT NOT NULL,
        payload TEXT NOT NULL,
        PRIMARY KEY(owner,l2,version,word_id)
      );
    `);
    return db;
  })().catch(error => { database = null; throw error; });
  return database;
}

function serialized<T>(work: () => Promise<T>): Promise<T> {
  const run = queue.then(work, work);
  queue = run.catch(() => undefined);
  return run;
}

function valid(scope: SavedWordMetadataScope): boolean {
  return Boolean(scope.owner && scope.l2 && scope.version &&
    scope.owner.length <= 256 && scope.l2.length <= 50 && scope.version.length <= 1024);
}

function current(scope: SavedWordMetadataScope, generation: number): boolean {
  return generation === epoch && scope.owner === activeOwner && versions.get(scope.l2) === scope.version;
}

function compact(value: SavedWordFilterMetadata): SavedWordFilterMetadata | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const out: SavedWordFilterMetadata = {};
  if (value.posAvailable === false) out.posAvailable = false;
  else if (value.part_of_speech === null || value.part_of_speech === undefined ||
    (typeof value.part_of_speech === 'string' && value.part_of_speech.length <= 128)) {
    if (value.part_of_speech !== undefined) out.part_of_speech = value.part_of_speech;
  } else return null;
  if (value.levelAvailable === false) out.levelAvailable = false;
  else if (value.levels === null || value.levels === undefined) {
    if (value.levels !== undefined) out.levels = value.levels;
  } else if (Array.isArray(value.levels) && value.levels.length <= 16 &&
    value.levels.every(level => level && typeof level === 'object' &&
      typeof level.scale === 'string' && (typeof level.value === 'string' || typeof level.value === 'number') &&
      level.scale.length <= 32 && String(level.value).length <= 128 &&
      (level.numeric === undefined || Number.isFinite(level.numeric)))) {
    out.levels = value.levels.map(level => ({
      scale: level.scale, value: level.value, numeric: level.numeric,
      basis: level.basis, source: typeof level.source === 'string' ? level.source.slice(0,128) : undefined,
    }));
  } else return null;
  return out.posAvailable === false && out.levelAvailable === false ? null : out;
}

/** Register scope immediately to fence pending work from an old owner or
 * version. Only one account's records are retained on this device. */
export function readSavedWordMetadataIndex(scope: SavedWordMetadataScope): Promise<Metadata> {
  if (!valid(scope)) return Promise.resolve(Object.create(null));
  if (activeOwner !== scope.owner) {
    epoch++;
    activeOwner = scope.owner;
    versions.clear();
  }
  versions.set(scope.l2, scope.version);
  const generation = epoch;
  return serialized(async () => {
    const result: Metadata = Object.create(null);
    const db = await getDB();
    if (!current(scope,generation)) return result;
    await db.runAsync('DELETE FROM metadata WHERE owner <> ?', [scope.owner]);
    await db.runAsync('DELETE FROM metadata WHERE owner = ? AND l2 = ? AND version <> ?', [scope.owner,scope.l2,scope.version]);
    const rows = await db.getAllAsync<{word_id:string;payload:string}>(
      'SELECT word_id, payload FROM metadata WHERE owner=? AND l2=? AND version=?',
      [scope.owner,scope.l2,scope.version]);
    if (!current(scope,generation)) return result;
    for (const row of rows) {
      try {
        const value = compact(JSON.parse(row.payload));
        if (value) result[row.word_id] = value;
      } catch { /* derived data can be rebuilt */ }
    }
    return result;
  }).catch(() => Object.create(null));
}

/** Merge confirmed fields and retire rows no longer in the authoritative
 * current roster. Bounded SQLite bindings; no persistent unresolved misses. */
export function writeSavedWordMetadataIndex(
  scope: SavedWordMetadataScope,
  metadata: Metadata,
  rosterIds: readonly string[],
): Promise<void> {
  if (!valid(scope)) return Promise.resolve();
  const generation = epoch;
  if (!current(scope,generation)) return Promise.resolve();
  // Snapshot caller-owned state before crossing the asynchronous boundary.
  const roster = new Set(rosterIds);
  const additions = Object.entries(metadata).flatMap(([id,value]) => {
    const projected = roster.has(id) ? compact(value) : null;
    return projected ? [[id,JSON.stringify(projected)]] : [];
  });
  return serialized(async () => {
    const db = await getDB();
    if (!current(scope,generation)) return;
    await db.withTransactionAsync(async () => {
      const keys = await db.getAllAsync<{word_id:string}>(
        'SELECT word_id FROM metadata WHERE owner=? AND l2=? AND version=?',
        [scope.owner,scope.l2,scope.version]);
      const deleted = keys.filter(row => !roster.has(row.word_id)).map(row => row.word_id);
      for (let i=0;i<deleted.length;i+=400) {
        if (!current(scope,generation)) return;
        const chunk=deleted.slice(i,i+400);
        await db.runAsync(`DELETE FROM metadata WHERE owner=? AND l2=? AND version=? AND word_id IN (${chunk.map(()=>'?').join(',')})`,
          [scope.owner,scope.l2,scope.version,...chunk]);
      }
      for (let i=0;i<additions.length;i+=100) {
        if (!current(scope,generation)) return;
        const chunk=additions.slice(i,i+100);
        await db.runAsync(`INSERT OR REPLACE INTO metadata(owner,l2,version,word_id,payload) VALUES ${chunk.map(()=>'(?,?,?,?,?)').join(',')}`,
          chunk.flatMap(([id,payload])=>[scope.owner,scope.l2,scope.version,id,payload]));
      }
    });
  }).catch(() => undefined);
}

/** Synchronously invalidate pending work before the serialized disk wipe.
 * Account switching invokes the same fences even if a wipe was interrupted. */
export function clearSavedWordMetadataIndex(): Promise<void> {
  epoch++;
  activeOwner=null;
  versions.clear();
  return serialized(async () => {
    const db=await getDB();
    await db.execAsync('DELETE FROM metadata');
  });
}

export const nativeSavedWordMetadataStore = {
  read: readSavedWordMetadataIndex,
  write: writeSavedWordMetadataIndex,
  clear: clearSavedWordMetadataIndex,
};
