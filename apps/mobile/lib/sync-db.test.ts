import { describe, it, expect, beforeEach, vi } from 'vitest';

/**
 * A database that cannot be opened must not disable the feature for the whole
 * session.
 *
 * `openSyncDB()` memoizes its open promise so concurrent callers share one
 * connection. It used to memoize the *rejected* promise too, so a single failure
 * (a corrupt `sync.db`, a full disk, a locked file) made every later call return
 * that same rejection — sync stayed dead until the app was relaunched. These
 * tests pin: a failed open is retried, and a successful open is still shared.
 */

const openDatabaseAsync = vi.fn();
const execAsync = vi.fn();

vi.mock('expo-sqlite', () => ({
  openDatabaseAsync: (...args: unknown[]) => openDatabaseAsync(...args),
}));

// The root vitest config aliases `@` to apps/web/src and the mobile config to
// apps/mobile, so this mock must satisfy BOTH logger shapes (the modules
// destructure category loggers such as `syncLogger`).
vi.mock('@/lib/logger', () => {
  const noop = () => {};
  const logger = { log: noop, logwarn: noop, logerr: noop };
  return { ...logger, syncLogger: logger, dictDbLogger: logger };
});

beforeEach(() => {
  vi.resetModules();
  openDatabaseAsync.mockReset();
  execAsync.mockReset();
  execAsync.mockResolvedValue(undefined);
});

/** Fresh module per test (the connection memo is module-level state). */
async function loadSyncDb() {
  return import('./sync-db');
}

describe('openSyncDB failure handling', () => {
  it('retries after a failed open instead of replaying the rejection forever', async () => {
    const { openSyncDB } = await loadSyncDb();
    openDatabaseAsync.mockRejectedValueOnce(new Error('sync.db is corrupt'));
    openDatabaseAsync.mockResolvedValueOnce({ execAsync });

    await expect(openSyncDB()).rejects.toThrow('sync.db is corrupt');

    // Before the fix this returned the same rejected promise again.
    const db = await openSyncDB();
    expect(db).toBeDefined();
    expect(openDatabaseAsync).toHaveBeenCalledTimes(2);
  });

  it('retries after a failed schema setup, not just a failed open', async () => {
    const { openSyncDB } = await loadSyncDb();
    openDatabaseAsync.mockResolvedValueOnce({ execAsync });
    execAsync.mockRejectedValueOnce(new Error('disk I/O error'));
    openDatabaseAsync.mockResolvedValueOnce({ execAsync });

    await expect(openSyncDB()).rejects.toThrow('disk I/O error');
    await expect(openSyncDB()).resolves.toBeDefined();
    expect(openDatabaseAsync).toHaveBeenCalledTimes(2);
  });

  it('still shares one connection between concurrent and later callers', async () => {
    const { openSyncDB } = await loadSyncDb();
    openDatabaseAsync.mockResolvedValue({ execAsync });

    const [a, b] = await Promise.all([openSyncDB(), openSyncDB()]);
    const c = await openSyncDB();
    expect(a).toBe(b);
    expect(b).toBe(c);
    expect(openDatabaseAsync).toHaveBeenCalledTimes(1);
  });
});

it('keeps the newest saved-word change under delayed pull echoes, with deletes winning ties', async () => {
  // Run the actual upsert against SQLite without opening the device database.
  const { DatabaseSync } = require('node:sqlite');
  const database = new DatabaseSync(':memory:');
  try {
    openDatabaseAsync.mockResolvedValue({
      execAsync: (sql: string) => database.exec(sql),
      runAsync: (sql: string, params: unknown[]) => database.prepare(sql).run(...params),
      getFirstAsync: (sql: string, params: unknown[]) => database.prepare(sql).get(...params),
    });
    const { mergePulledSavedWord, getEntityCacheRow } = await loadSyncDb();
    const id = 'es::w123';
    const apply = (time: number, deleted: boolean) => mergePulledSavedWord(id, '{}', time, deleted);
    expect(await apply(10, true)).toBe(true);
    expect(await apply(20, false)).toBe(true);
    expect(await apply(10, true)).toBe(false);
    expect(await apply(20, false)).toBe(false);
    expect((await getEntityCacheRow('saved_word', id))?.deleted_at).toBeNull();
    expect(await apply(20, true)).toBe(true);
    expect(await apply(20, false)).toBe(false);
    expect((await getEntityCacheRow('saved_word', id))?.deleted_at).toBe(20);
  } finally {
    database.close();
  }
});

it('snapshot-only pulls enrich existing saved rows but never resurrect tombstones', async () => {
  const { DatabaseSync } = require('node:sqlite');
  const database = new DatabaseSync(':memory:');
  try {
    openDatabaseAsync.mockResolvedValue({
      execAsync: (sql: string) => database.exec(sql),
      runAsync: (sql: string, params: unknown[]) => database.prepare(sql).run(...params),
      getFirstAsync: (sql: string, params: unknown[]) => database.prepare(sql).get(...params),
    });
    const { mergePulledSavedWord, mergePulledSavedWordSnapshot, getEntityCacheRow } = await loadSyncDb();
    const wordId = 'es-d93278563e48';
    const id = 'es::' + wordId;
    const snapshot = { l1: 'en', entry: { id: wordId, definitions: ['based'] } };
    const enrich = () => mergePulledSavedWordSnapshot(id, wordId, JSON.stringify(snapshot));
    expect(await enrich()).toBe(false); // missing membership
    await mergePulledSavedWord(id, JSON.stringify({ word: { id: wordId, forms: ['fincada'] } }), 20, false);
    expect(await enrich()).toBe(true);
    const row = await getEntityCacheRow('saved_word', id);
    expect(JSON.parse(row!.payload).word.entrySnapshot).toEqual(snapshot);
    expect(row!.updated_at).toBe(20);
    expect(await enrich()).toBe(false); // immutable first snapshot
    await mergePulledSavedWord(id, '{}', 21, true);
    expect(await enrich()).toBe(false);
    expect((await getEntityCacheRow('saved_word', id))?.deleted_at).toBe(21);
  } finally {
    database.close();
  }
});

it('stores independent offline settings edits and overlays only the active account', async () => {
  const { DatabaseSync } = require('node:sqlite');
  const database = new DatabaseSync(':memory:');
  try {
    openDatabaseAsync.mockResolvedValue({
      execAsync: (sql: string) => database.exec(sql),
      runAsync: (sql: string, params: unknown[]) => database.prepare(sql).run(...params),
      getFirstAsync: (sql: string, params: unknown[]) => database.prepare(sql).get(...params),
      getAllAsync: (sql: string) => database.prepare(sql).all(),
      withTransactionAsync: (fn: () => Promise<void>) => fn(),
    });
    const { enqueueOutboxOp, pendingSettings, listOutbox, getEntityCacheRow } = await loadSyncDb();
    for (const [i, name] of ['dailyNewLimit', 'dayStartHour'].entries()) {
      await enqueueOutboxOp({
        entity: 'settings', entityId: 'v2', op: 'upsert', updatedAt: i + 1,
        payload: { owner: 'fixture', changes: [{ id: String(i), at: i + 1, path: ['review', name], value: i + 1 }] },
      });
    }
    expect(new Set((await listOutbox()).map(r => r.idempotency_key)).size).toBe(2);
    expect(await pendingSettings('fixture')).toHaveLength(2);
    expect(await pendingSettings('other')).toEqual([]);
    expect(await getEntityCacheRow('settings', 'v2')).toBeFalsy();
  } finally { database.close(); }
});
