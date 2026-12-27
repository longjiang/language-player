import { resolveSavedEntrySnapshot, type SavedEntrySnapshot } from '@langplayer/shared';
/**
 * SPEC-053 Phase 2 — durable outbox sync engine.
 *
 * Write path: local SQLite (entity_cache + outbox in one transaction), then a
 * debounced flush. Sync loop: pull → merge (LWW + tombstones) → push FIFO →
 * ack → advance cursor. Never runs two syncs at once, never drops a row that
 * the server hasn't acknowledged, and retries with exponential backoff.
 */

import { AppState } from 'react-native';
import { acknowledgesSettings, type SettingsAck } from '@langplayer/shared';
import { repairSyncPayload } from '@langplayer/utils';
import { PYTHON_API_URL } from '@/lib/api-url';
import { authenticatedFetch } from '@/lib/authenticated-fetch';
import { isOfflineModeEnabled } from '@/lib/offline-mode';
import { isExpectedSyncRejection } from '@/lib/sync-rejection';
import {
  gatewaySkipError,
  isSyncGatewayStatus,
  pushBatchIsolatingGateway,
  type SyncPushBatchReply,
  type SyncPushResult,
} from '@/lib/sync-gateway';
import { splitOutboxRows } from '@/lib/outbox-payload';
import { deleteEpub, listEpubs, updateEpubMeta } from '@/lib/epub-store';
import { EPUB_SYNC_ENTITY, patchFromPayload } from '@/lib/epub-sync-merge';
import {
  getConnectivity,
  subscribeConnectivity,
  startConnectivity,
} from '@/lib/connectivity';
import { syncLogger } from '@/lib/logger';
import {
  enqueueOutboxOp,
  getEntityCache,
  getEntityCacheRow,
  getOutboxStats,
  getOutboxEntityBreakdown,
  getSyncMeta,
  listPendingOutbox,
  markOutboxError,
  mergePulledSavedWord,
  mergePulledSavedWordSnapshot,
  setEntityCacheDeleted,
  setSyncMeta,
  upsertEntityCache,
  deleteOutboxRowsIfUnchanged,
  resetOutboxErrors,
  type OutboxOp,
} from '@/lib/sync-db';

const { log, logwarn, logerr } = syncLogger;

const MAX_PUSH_ATTEMPTS = 5;
const FLUSH_DEBOUNCE_MS = 1500;
const RETRY_INTERVAL_MS = 30000;
/**
 * Hard cap for one sync fetch (pull or push). RN's fetch has NO default
 * timeout: a stalled connection used to hang the cycle forever — `syncing`
 * stayed true (the Sync-now spinner spins forever) and, because in-flight
 * outbox rows are never coalesced into, every new save during the hang
 * inserted a fresh outbox row (the "long queue of mostly saved words").
 */
const FETCH_TIMEOUT_MS = 60_000;
/** Log a warning when one sync cycle takes this long (stuck-cycle probe). */
const CYCLE_WARN_MS = 30_000;

export interface SyncStatusSnapshot {
  connectivity: 'online' | 'offline' | 'unknown';
  offlineMode: boolean;
  effectiveOffline: boolean;
  syncing: boolean;
  pendingCount: number;
  errorCount: number;
  lastSyncAt: number | null;
  lastError: string | null;
}

export interface SyncOpInput {
  entity: string;
  entityId: string;
  op: OutboxOp;
  payload: Record<string, unknown>;
  updatedAt?: number;
}

export interface OutboxSnapshot {
  id: string;
  entity: string;
  entity_id: string;
  op: OutboxOp;
  payload: Record<string, unknown>;
  created_at: number;
  updated_at: number;
  attempts: number;
  last_error: string | null;
  status: 'pending' | 'error';
}

const statusListeners = new Set<(s: SyncStatusSnapshot) => void>();
const entityListeners = new Map<string, Set<(entityId: string) => void>>();
/**
 * Rows the SERVER confirmed this session (a push ack that was not dropped).
 * Separate from `entityListeners`, which the pull path fires for every applied
 * change: subscribers that reconcile local state against an authoritative
 * snapshot need "the server has this row" as a fact, not "a change arrived".
 * `useSrs` uses it so a card minted this session is never treated as
 * server-absent just because the snapshot it holds predates the ack (SPEC-066).
 */
const entityConfirmedListeners = new Set<
  (entity: string, entityId: string) => void
>();
const srsCapListeners = new Set<(entityId: string) => void>();
const remapListeners = new Set<
  (entity: string, tempId: string, serverId: string, l2Code?: string) => void
>();

let authProvider: () => { userId: string | null } = () => ({ userId: null });
let engineStarted = false;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let retryTimer: ReturnType<typeof setInterval> | null = null;
let syncing = false;
let connectivity = 'unknown' as SyncStatusSnapshot['connectivity'];
let offlineMode = false;
/** Outbox rows captured in the current push batch — never coalesce into them. */
const inFlightOutboxIds = new Set<string>();

const status: SyncStatusSnapshot = {
  connectivity: 'unknown',
  offlineMode: false,
  effectiveOffline: true,
  syncing: false,
  pendingCount: 0,
  errorCount: 0,
  lastSyncAt: null,
  lastError: null,
};

function publishStatus(): void {
  const snapshot: SyncStatusSnapshot = { ...status };
  for (const cb of statusListeners) cb(snapshot);
}

/** fetch() with a hard timeout (AbortController) — see FETCH_TIMEOUT_MS. */
async function fetchWithTimeout(
  input: string,
  init?: RequestInit,
  label = 'sync',
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  const started = Date.now();
  try {
    const res = await authenticatedFetch(input, { ...init, signal: controller.signal });
    log(`[sync] ${label} http=${res.status} elapsed=${Date.now() - started}ms`);
    return res;
  } catch (err) {
    const aborted = (err as Error)?.name === 'AbortError';
    logwarn(
      `[sync] ${label} ${aborted ? 'TIMED OUT' : 'failed'} after ${Date.now() - started}ms`,
      (err as Error)?.message ?? err,
    );
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function refreshPendingCount(): Promise<void> {
  const stats = await getOutboxStats();
  status.pendingCount = stats.pending;
  status.errorCount = stats.error;
  publishStatus();
}

function notifyEntity(entity: string, entityId: string): void {
  entityListeners.get(entity)?.forEach((cb) => cb(entityId));
}

function notifyEntityConfirmed(entity: string, entityId: string): void {
  entityConfirmedListeners.forEach((cb) => cb(entity, entityId));
}

function notifyRemap(
  entity: string,
  tempId: string,
  serverId: string,
  l2Code?: string,
): void {
  remapListeners.forEach((cb) => cb(entity, tempId, serverId, l2Code));
}

// ── Public write API ────────────────────────────────────────────────

/** Write-through: cache + durable outbox in one transaction, then flush soon. */
export async function enqueueSyncOp(input: SyncOpInput): Promise<void> {
  const { entity, entityId, op, payload, updatedAt } = input;
  await enqueueOutboxOp({
    entity,
    entityId,
    op,
    payload,
    updatedAt: updatedAt ?? Date.now(),
    skipCoalesceIds: inFlightOutboxIds.size > 0 ? inFlightOutboxIds : undefined,
  });
  log(`[sync] enqueued ${op} ${entity}:${entityId}`);
  await refreshPendingCount();
  scheduleFlush();
  log(`[sync] outbox now pending=${status.pendingCount} error=${status.errorCount}`);
}

function scheduleFlush(): void {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void runSyncNow();
  }, FLUSH_DEBOUNCE_MS);
}

// ── Sync loop ───────────────────────────────────────────────────────

async function pullChanges(userId: string): Promise<void> {
  const cursorKey = `cursor_${userId}`;
  const cursor = Number((await getSyncMeta(cursorKey)) ?? 0);
  let next = cursor;
  let totalApplied = 0;
  let totalSkipped = 0;

  for (let page = 0; page < 20; page++) {
    log(`[sync] pull page ${page} user=${userId} cursor=${next} limit=500`);
    const res = await fetchWithTimeout(
      `${PYTHON_API_URL}/sync/pull?cursor=${next}&limit=500`,
      undefined,
      'pull',
    );
    if (!res.ok) {
      if (res.status === 401) throw new Error('Unauthorized');
      throw new Error(`pull failed: HTTP ${res.status}`);
    }
    const data = (await res.json()) as {
      cursor: number;
      changes: Array<{
        id: number;
        entity: string;
        entity_id: string;
        op: string;
        payload: Record<string, unknown>;
        updated_at: number;
        deleted: boolean;
      }>;
      has_more: boolean;
    };

    let applied = 0;
    let skipped = 0;
    for (const change of data.changes) {
      if (authProvider().userId !== userId) return;
      if (change.entity === 'settings') change.payload = { ...change.payload, owner: userId };
      const outcome = await mergeChange(change);
      if (outcome === 'applied') applied++;
      else skipped++;
    }
    next = data.cursor;
    await setSyncMeta(cursorKey, String(next));
    totalApplied += applied;
    totalSkipped += skipped;
    log(`[sync] pull page ${page} done changes=${data.changes.length} applied=${applied} skipped=${skipped} cursor→${next} has_more=${data.has_more}`);
    if (!data.has_more || data.changes.length === 0) break;
  }
  log(`[sync] pull complete user=${userId} applied=${totalApplied} skipped=${totalSkipped} cursor=${next}`);
}

/**
 * Apply a merged `epub_book` change to the local bookshelf (SPEC-065 § Pull/
 * merge).
 *
 * The engine's generic merge already decided LWW and wrote `entity_cache`; this
 * bridge mirrors the winning row into the EPUB metadata, which is what the
 * bookshelf and the resume path actually read:
 *
 * - **local book exists** (matched by `bookId`): write the portable location and
 *   `readChars` (derived from `progress` against the local `totalChars`) plus
 *   `syncUpdatedAt` back into `lp_epub_library_v1`;
 * - **local book does not exist**: leave the row in `entity_cache` only — v1
 *   shows no remote-only shelf card, and import-time reconciliation applies it
 *   when the book is imported on this device;
 * - **tombstone**: remove the local shelf entry when nothing newer is held here.
 *
 * A failure is logged and swallowed: a bad row must never abort a sync cycle.
 */
async function applyEpubBookChange(
  bookId: string,
  payload: Record<string, unknown>,
  updatedAt: number,
  deleted: boolean,
): Promise<void> {
  try {
    const books = await listEpubs();
    const local = books.find((b) => b.bookId === bookId || b.id === bookId);
    if (!local) {
      log(`[sync] epub_book ${bookId.slice(0, 12)}… has no local book — kept in the entity cache for import reconciliation`);
      return;
    }
    if (deleted) {
      if ((local.syncUpdatedAt ?? 0) <= updatedAt) {
        await deleteEpub(local);
        log(`[sync] epub_book ${bookId.slice(0, 12)}… tombstoned — removed the local shelf entry`);
      }
      return;
    }
    // Local progress newer than the row: it is queued in the outbox and will be
    // pushed, so do not let this row overwrite it.
    if ((local.syncUpdatedAt ?? 0) > updatedAt) {
      log(`[sync] epub_book ${bookId.slice(0, 12)}… local is newer (${local.syncUpdatedAt} > ${updatedAt}) — keeping local`);
      return;
    }
    const patch = patchFromPayload(local, payload, updatedAt);
    if (!patch) return;
    await updateEpubMeta(local.id, patch);
    log(`[sync] epub_book ${bookId.slice(0, 12)}… applied remote progress readChars=${patch.readChars ?? local.readChars} loc=${JSON.stringify(patch.syncLocation ?? null)}`);
  } catch (err) {
    // non-info-level: a caught storage exception in the merge bridge — stack
    // trace needed to tell a bad payload from an unreadable library.
    logwarn(`[sync] epub_book ${bookId.slice(0, 12)}… could not apply the remote row: ${(err as Error)?.message ?? err}`);
  }
}

async function mergeChange(change: {
  entity: string;
  entity_id: string;
  op: string;
  payload: Record<string, unknown>;
  updated_at: number;
  deleted: boolean;
}): Promise<'applied' | 'skipped'> {
  const { entity, entity_id: entityId, updated_at: updatedAt, deleted } = change;
  if (entity === 'saved_word_snapshot') {
    const { l2, wordId, entrySnapshot } = change.payload ?? {};
    if (deleted || typeof l2 !== 'string' || typeof wordId !== 'string' || entityId !== `${l2}::${wordId}`) return 'skipped';
    const snapshot = resolveSavedEntrySnapshot(wordId, l2, entrySnapshot as SavedEntrySnapshot | undefined);
    if (!snapshot || !await mergePulledSavedWordSnapshot(entityId, wordId, JSON.stringify(snapshot))) return 'skipped';
    notifyEntity('saved_word', entityId);
    return 'applied';
  }
  if (entity === 'saved_word') {
    const changed = await mergePulledSavedWord(
      entityId, JSON.stringify(change.payload ?? {}), updatedAt, deleted,
    );
    if (!changed) return 'skipped';
    notifyEntity(entity, entityId);
    return 'applied';
  }
  const existing = await getEntityCacheRow(entity, entityId);

  if (deleted) {
    if (!existing || (existing.deleted_at ?? 0) < updatedAt) {
      await setEntityCacheDeleted(entity, entityId, updatedAt);
      if (entity === EPUB_SYNC_ENTITY) await applyEpubBookChange(entityId, {}, updatedAt, true);
      notifyEntity(entity, entityId);
      return 'applied';
    }
    return 'skipped';
  }
  // Local tombstone wins over an older remote upsert.
  if (existing?.deleted_at != null && existing.deleted_at >= updatedAt) return 'skipped';
  // Local newer write wins (it is still in the outbox and will be pushed).
  if (existing && existing.updated_at > updatedAt) return 'skipped';

  await upsertEntityCache(
    entity,
    entityId,
    JSON.stringify(change.payload ?? {}),
    updatedAt,
    null,
  );
  if (entity === EPUB_SYNC_ENTITY) {
    await applyEpubBookChange(entityId, change.payload ?? {}, updatedAt, false);
  }
  notifyEntity(entity, entityId);
  return 'applied';
}

async function pushOutbox(userId: string): Promise<number> {
  const rows = await listPendingOutbox();
  if (rows.length === 0) {
    log('[sync] push skip — outbox empty');
    return 0;
  }
  log(`[sync] push start ops=${rows.length}`);

  // Mark this batch as in-flight so concurrent edits can't coalesce into the
  // rows being sent (which would let a stale ack delete the newer edit).
  inFlightOutboxIds.clear();
  for (const r of rows) inFlightOutboxIds.add(r.id);

  // Split out the rows whose payload cannot be read BEFORE building the request.
  // A corrupt payload used to reject the whole `Promise.all` that built the body,
  // so a single bad row stopped every other op from syncing — for good. Such a
  // row is marked failed instead (visible on the Sync Status screen, and no
  // longer blocking the queue).
  const { usable, corrupt } = splitOutboxRows(rows);
  for (const r of corrupt) {
    logerr(`[sync] outbox row ${r.entity}:${r.entity_id} has a corrupt payload — marking it failed`); // non-info-level: caught exception — stack trace needed
    await markOutboxError(r.id, 'corrupt payload: not valid JSON', r.attempts + 1, 'error');
  }

  const prepared: Array<{
    idempotency_key: string;
    entity: string;
    entity_id: string;
    op: string;
    payload: Record<string, unknown>;
    updated_at: number;
  }> = [];
  for (const r of usable) {
    let payload = r.parsedPayload;
    if (r.entity === 'settings' && payload.owner && payload.owner !== userId) continue;
    // Self-heal legacy partial payloads (queued before the whole-row contract)
    // so strict server validation can't strand them forever.
    if (r.op === 'upsert' && r.entity !== 'settings') {
      try {
        const cached = await getEntityCacheRow(r.entity, r.entity_id);
        const source = cached && cached.deleted_at == null
          ? JSON.parse(cached.payload) as Record<string, unknown>
          : null;
        const repaired = repairSyncPayload(r.entity, payload, source);
        if (JSON.stringify(repaired) !== JSON.stringify(payload)) {
          log(`[sync] repaired ${r.entity}:${r.entity_id} legacy payload — ${Object.keys(repaired).join(',')}`);
        }
        payload = repaired;
      } catch {
        // Unrepairable — leave as-is; the server will reject loudly.
      }
    }
    prepared.push({
      idempotency_key: r.idempotency_key,
      entity: r.entity,
      entity_id: r.entity_id,
      op: r.op,
      payload,
      updated_at: r.updated_at,
    });
  }

  if (prepared.length === 0) {
    log('[sync] push skip — no row with a readable payload');
    await refreshPendingCount();
    return 0;
  }

  try {
    const acked: string[] = [];
    const byKey = new Map(rows.map((r) => [r.idempotency_key, r]));
    const byId = new Map(rows.map((r) => [r.id, r]));
    let okCount = 0;
    let failedCount = 0;
    let skippedCount = 0;

    /**
     * A 413/418 response is the gate refusing the whole HTTP body before
     * Flask sees it (SPEC-113): no op was applied and there are no per-op
     * results. Split to find the op(s) the gate objects to instead of
     * retrying the same blocked batch forever (2026-12-17).
     */
    const sendBatch = async (batch: typeof prepared): Promise<SyncPushBatchReply> => {
      if (authProvider().userId !== userId) throw new Error('Sync account changed');
      const res = await fetchWithTimeout(
        `${PYTHON_API_URL}/sync/push`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ops: batch }),
        },
        'push',
      );
      if (res.ok) {
        const data = (await res.json()) as { results: SyncPushResult[] };
        return { kind: 'results', results: data.results };
      }
      if (isSyncGatewayStatus(res.status)) return { kind: 'gateway', status: res.status };
      if (res.status === 401) throw new Error('Unauthorized');
      throw new Error(`push failed: HTTP ${res.status}`);
    };

    const applyResults = async (batch: typeof prepared, results: SyncPushResult[]): Promise<void> => {
      if (authProvider().userId !== userId) throw new Error('Sync account changed');
      const batchKeys = new Set(batch.map((p) => p.idempotency_key));
      for (const result of results) {
        const row = byKey.get(result.idempotency_key);
        if (!row || !batchKeys.has(result.idempotency_key)) continue;
        if (result.ok) {
          if (row.entity === 'settings') {
            const sent = JSON.parse(row.payload);
            const reply = result as Partial<SettingsAck>;
            if (sent.changes && !acknowledgesSettings(reply, sent.changes)) {
              throw new Error('Missing settings field acknowledgement');
            }
            if (reply.settings_v2) {
              const version = Date.parse(reply.settings_v2.ts);
              const cached = await getEntityCacheRow('settings', 'v2');
              if (Number.isFinite(version) && (!cached || version >= cached.updated_at)) {
                await upsertEntityCache('settings', 'v2', JSON.stringify({
                  settings_v2: reply.settings_v2, owner: userId,
                }), version);
              }
            }
          }
          okCount++;
          if (result.dropped) {
            log(`[sync] push dropped ${row.entity}:${row.entity_id} idem=${row.idempotency_key} — no-op`);
          } else {
            log(`[sync] push ok ${row.entity}:${row.entity_id} idem=${row.idempotency_key}`);
            // The server holds this row now. Told apart from the pull-path
            // notification (which also fires for this device's own writes coming
            // back through user_sync_log and says nothing about server presence).
            if (row.op === 'upsert') {
              notifyEntityConfirmed(row.entity, result.entity_id ?? row.entity_id);
            }
          }
          acked.push(row.id);
          // Temp-ID remap for offline note creates (and any future temp-ID flow).
          if (
            result.entity === 'note' &&
            row.op === 'upsert' &&
            result.entity_id &&
            result.entity_id !== row.entity_id
          ) {
            const payload = JSON.parse(row.payload) as Record<string, unknown>;
            notifyRemap('note', row.entity_id, result.entity_id, String(payload.l2 ?? ''));
          }
        } else if (isExpectedSyncRejection(result.error)) {
          // Expected free-tier rejection (SPEC-066 Phase 5): the rating exceeds
          // the daily cap and cannot sync today. Ack/drop the op instead of
          // surfacing a sync-screen error or retrying forever — the review UI
          // shows the upgrade banner at the local cap.
          if (row.entity === 'srs_card' && row.op === 'upsert') {
            srsCapListeners.forEach((cb) => cb(row.entity_id));
          }
          log(`[sync] push expected rejection ${row.entity}:${row.entity_id} — ${result.error}`);
          acked.push(row.id);
        } else {
          failedCount++;
          const attempts = row.attempts + 1;
          const failed = attempts >= MAX_PUSH_ATTEMPTS;
          await markOutboxError(
            row.id,
            result.error ?? 'sync push rejected',
            attempts,
            failed ? 'error' : 'pending',
          );
          logwarn(`[sync] push op failed ${row.entity}:${row.entity_id}`, result.error);
        }
      }
    };

    await pushBatchIsolatingGateway({
      batch: prepared,
      send: sendBatch,
      applyResults,
      skipOp: async (op, status) => {
        const row = byKey.get(op.idempotency_key);
        if (!row) return;
        await markOutboxError(row.id, gatewaySkipError(status), row.attempts + 1, 'error');
        skippedCount++;
        // Info level: one deterministic gate refusal is a queue-shaping fact,
        // not an exception. Repeating this batch would block every later op.
        log(`[sync] push skipped ${row.entity}:${row.entity_id} — gate HTTP ${status}; it no longer blocks the queue`);
      },
      onSplit: (size, status) => {
        log(`[sync] push gateway HTTP ${status} for ${size} ops — splitting to isolate`);
      },
    });

    if (acked.length > 0) {
      // Version-checked ack: only delete rows that still match the snapshot
      // (idempotency key + updated_at). A row edited mid-flight keeps a
      // separate newer row and must survive this ack.
      const ackEntries = acked
        .map((id) => byId.get(id))
        .filter((r): r is NonNullable<typeof r> => !!r)
        .map((r) => ({ id: r.id, idempotencyKey: r.idempotency_key, updatedAt: r.updated_at }));
      await deleteOutboxRowsIfUnchanged(ackEntries);
      if (acked.some(id => byId.get(id)?.entity === 'settings')) notifyEntity('settings', 'v2');
      log(`[sync] ✅ push done ok=${okCount} failed=${failedCount} skipped=${skippedCount} acked=${acked.length}`);
    } else if (skippedCount > 0) {
      log(`[sync] push done ok=0 failed=${failedCount} skipped=${skippedCount} acked=0`);
    }
    return acked.length;
  } finally {
    inFlightOutboxIds.clear();
  }
}

/**
 * Run one sync cycle (pull → merge → push → ack). Never runs concurrently.
 * Safe to call from any trigger; it no-ops when offline, signed out, or busy.
 */
export async function runSyncNow(): Promise<void> {
  if (syncing) {
    log('[sync] runSyncNow skipped — already running');
    return;
  }
  const { userId } = authProvider();
  if (!userId || isOfflineModeEnabled() || getConnectivity() === 'offline') {
    log(`[sync] runSyncNow skipped — userId=${userId} offlineMode=${isOfflineModeEnabled()} connectivity=${getConnectivity()}`);
    await refreshPendingCount();
    return;
  }

  syncing = true;
  status.syncing = true;
  publishStatus();
  const cycleStarted = Date.now();
  const cycleTimer = setTimeout(() => {
    logwarn(`[sync] ⚠️ cycle STILL RUNNING after ${CYCLE_WARN_MS / 1000}s — stuck fetch? userId=${userId}`);
  }, CYCLE_WARN_MS);
  // Queue composition diagnostic: which entities are pending/error (the
  // "long queue of mostly saved words" question).
  try {
    const breakdown = await getOutboxEntityBreakdown();
    if (breakdown.length > 0) {
      log(`[sync] queue: ${breakdown.map((b) => `${b.entity}:${b.status}=${b.cnt}`).join(' ')}`);
    }
  } catch {
    // Non-fatal diagnostic.
  }
  log(`[sync] ▶ cycle start user=${userId} pending=${status.pendingCount}`);
  try {
    await pullChanges(userId);
    if (authProvider().userId !== userId) return;
    const pushed = await pushOutbox(userId);
    if (pushed > 0) await refreshPendingCount();
    status.lastSyncAt = Date.now();
    status.lastError = null;
    status.syncing = false;
    await setSyncMeta('last_sync_at', String(status.lastSyncAt));
    if (status.pendingCount === 0 && status.errorCount === 0) {
      log('[sync] ✅ outbox empty — all changes synced');
    }
    log(`[sync] ✅ cycle done pushed=${pushed} lastSyncAt=${status.lastSyncAt} elapsed=${Date.now() - cycleStarted}ms`);
  } catch (e) {
    status.lastError = (e as Error)?.message ?? String(e);
    logwarn('[sync] sync cycle failed:', status.lastError);
  } finally {
    clearTimeout(cycleTimer);
    syncing = false;
    status.syncing = false;
    // Best effort: a rejecting `refreshPendingCount` here (sync.db unopenable)
    // used to make `runSyncNow` reject AFTER clearing the spinner, and every
    // caller uses `void runSyncNow()` — so it surfaced as an unhandled rejection.
    try {
      await refreshPendingCount();
    } catch (e) {
      logwarn('[sync] could not refresh the pending count:', (e as Error)?.message ?? e);
    }
  }
}

// ── Subscriptions ───────────────────────────────────────────────────

export function subscribeSyncStatus(cb: (s: SyncStatusSnapshot) => void): () => void {
  statusListeners.add(cb);
  cb({ ...status });
  return () => statusListeners.delete(cb);
}

export function subscribeEntity(
  entity: string,
  cb: (entityId: string) => void,
): () => void {
  let set = entityListeners.get(entity);
  if (!set) {
    set = new Set();
    entityListeners.set(entity, set);
  }
  set.add(cb);
  return () => {
    set!.delete(cb);
    if (set!.size === 0) entityListeners.delete(entity);
  };
}

/** Subscribe to backend free-cap rejections for SRS card upserts. */
export function subscribeSrsCapRejection(
  cb: (entityId: string) => void,
): () => void {
  srsCapListeners.add(cb);
  return () => srsCapListeners.delete(cb);
}

/**
 * Subscribe to SERVER CONFIRMATIONS of pushed rows: `entity:entityId` was
 * accepted (not dropped) by `/sync/push`, so the server holds it now. Unlike
 * `subscribeEntity` — fired by the pull path for every applied change, including
 * this device's own writes echoed back through `user_sync_log` — this is a fact
 * about server presence, which is what reconciliation against a snapshot needs.
 */
export function subscribeEntityConfirmed(
  cb: (entity: string, entityId: string) => void,
): () => void {
  entityConfirmedListeners.add(cb);
  return () => entityConfirmedListeners.delete(cb);
}

export function subscribeRemap(
  cb: (entity: string, tempId: string, serverId: string, l2Code?: string) => void,
): () => void {
  remapListeners.add(cb);
  return () => remapListeners.delete(cb);
}

export function getEntityCacheRows(entity: string) {
  return getEntityCache(entity);
}

export async function getOutboxSnapshot(): Promise<OutboxSnapshot[]> {
  const { listOutbox } = await import('@/lib/sync-db');
  const rows = await listOutbox();
  // One corrupt payload must not hide every other pending op (this feeds the
  // notes list's pending markers and the pending count).
  const { usable, corrupt } = splitOutboxRows(rows);
  for (const r of corrupt) {
    logerr(`[sync] outbox row ${r.entity}:${r.entity_id} could not be read — skipping it in the snapshot`); // non-info-level: caught exception — stack trace needed
  }
  return usable.map((r) => ({
    id: r.id,
    entity: r.entity,
    entity_id: r.entity_id,
    op: r.op,
    payload: r.parsedPayload,
    created_at: r.created_at,
    updated_at: r.updated_at,
    attempts: r.attempts,
    last_error: r.last_error,
    status: r.status,
  }));
}

/** Reset failed ops to pending and flush (Sync Status screen retry). */
export async function retryFailedOps(): Promise<void> {
  const reset = await resetOutboxErrors();
  if (reset > 0) {
    log(`[sync] reset ${reset} failed op(s) for retry`);
    await refreshPendingCount();
    await runSyncNow();
  }
}

// ── Lifecycle ───────────────────────────────────────────────────────

/**
 * Start the engine (idempotent). Call once from SyncStatusProvider, after the
 * auth provider is mounted. Returns a stop function.
 */
export function startSyncEngine(getAuth: () => { userId: string | null }): () => void {
  authProvider = getAuth;
  if (engineStarted) return () => {};
  engineStarted = true;
  log('[sync] engine started');

  const unsubConnectivity = subscribeConnectivity((c) => {
    connectivity = c;
    status.connectivity = c;
    status.effectiveOffline = offlineMode || c === 'offline';
    publishStatus();
    if (c === 'online') void runSyncNow();
  });

  const unsubAppState = AppState.addEventListener('change', (state) => {
    if (state === 'active') void runSyncNow();
  });

  retryTimer = setInterval(() => {
    void runSyncNow();
  }, RETRY_INTERVAL_MS);

  startConnectivity();
  void refreshPendingCount();
  void runSyncNow();

  return () => {
    unsubConnectivity();
    unsubAppState.remove();
    if (retryTimer) clearInterval(retryTimer);
    if (flushTimer) clearTimeout(flushTimer);
    engineStarted = false;
    log('[sync] engine stopped');
  };
}

/**
 * Reset in-memory sync state after a logout wipe (the outbox/entity_cache
 * rows are deleted by the caller). Pending counts go to zero and listeners
 * are notified so the header icon clears immediately.
 */
export async function resetSyncEngineForLogout(): Promise<void> {
  inFlightOutboxIds.clear();
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  syncing = false;
  status.syncing = false;
  status.pendingCount = 0;
  status.errorCount = 0;
  status.lastSyncAt = null;
  status.lastError = null;
  await refreshPendingCount();
  publishStatus();
  log('[sync] engine reset for logout');
}

/** Keep the manual Offline Mode toggle in sync with the status snapshot. */
export function setEngineOfflineMode(enabled: boolean): void {
  offlineMode = enabled;
  status.offlineMode = enabled;
  status.effectiveOffline = enabled || connectivity === 'offline';
  publishStatus();
  if (!enabled) void runSyncNow();
}
