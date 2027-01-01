import { mergeMobileOccurrences } from '@/lib/saved-source-occurrences';
import { appendSavedWord, findSavedLlmPopupQuery } from '@langplayer/utils';
import React, { createContext, useContext, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { useAuth } from './AuthContext';
import { useSavedWordApi } from '@langplayer/api-client';
import {
  decomposeWordId,
  isSameEntryId,
  resolveSavedEntrySnapshot,
  createSavedEntrySnapshot,
  type SavedEntrySnapshot,
  type DictionaryEntry,
  type LlmGeneratedEntry,
  type SavedLexicalItemRecord,
  type SavedLexicalItemStore,
  type SavedWordContext,
} from '@langplayer/shared';
import { log, logwarn, syncLogger } from '@/lib/logger';
import { enqueueSyncOp, subscribeEntity } from '@/lib/sync-engine';
import { getEntityCacheRow, listOutbox } from '@/lib/sync-db';
import { getOfflineEntryById } from '@/lib/dictionary-db';
import { setCachedEntryById } from '@/lib/dictionary-cache';
import { isOfflineModeEnabled } from '@/lib/offline-mode';
import { savedWordBackup, SAVED_WORDS_OWNER_KEY, SAVED_WORDS_KEY as STORAGE_KEY } from '@/lib/saved-word-backup';
const LEGACY_PENDING_OPS_KEY = 'zthSavedWordsPendingOps';

export interface SavedWordMeta {
  id: string;
  head?: string;
  dictionaryId?: string;
  entryId?: string;
  savedAt?: string;
  forms?: string[];
  date?: number;
  context?: Record<string, unknown>;
  canonicalEntry?: DictionaryEntry;
  canonicalEntryL1?: string;
  canonicalEntryRecovered?: boolean;
  entrySnapshot?: SavedEntrySnapshot;
  llmEntry?: LlmGeneratedEntry;
  /** Offline + online enrichment both failed; render without a spinner. */
  unresolvable?: boolean;
  /** Per-save context instances (server shape: timestamp/form/context). */
  instances?: Array<{ timestamp: number; form: string; context: SavedWordContext }>;
}

type SavedWordsStore = Record<string, SavedWordMeta[]>;

/** Map a mobile SavedWordMeta to the server's SavedLexicalItemRecord shape. */
function toServerRecord(meta: SavedWordMeta): SavedLexicalItemRecord {
  const forms = meta.forms?.length ? meta.forms : [meta.head ?? meta.id];
  let date = typeof meta.date === 'number'
    ? meta.date
    : (meta.savedAt ? Date.parse(meta.savedAt) : Date.now());
  if (!Number.isFinite(date)) date = Date.now();
  return {
    id: meta.id,
    entrySnapshot: meta.entrySnapshot,
    forms,
    date,
    context: meta.context as SavedWordContext | undefined,
    instances: meta.instances,
  };
}

/** Map a server SavedLexicalItemRecord back to a mobile SavedWordMeta. */
function toLocalMeta(record: SavedLexicalItemRecord, l2?: string): SavedWordMeta {
  return {
    id: record.id,
    entrySnapshot: l2 ? resolveSavedEntrySnapshot(record.id, l2, record.entrySnapshot) : record.entrySnapshot,
    head: record.forms?.[0] ?? record.context?.form,
    forms: record.forms,
    date: record.date,
    context: record.context ? { ...record.context } : undefined,
    // Preserve server-side instances (per-save context sentences) so review
    // cards and saved-word metadata show context across devices.
    ...(record.instances
      ? { instances: record.instances as SavedWordMeta['instances'] }
      : {}),
  };
}

function storeToLocal(server: SavedLexicalItemStore): SavedWordsStore {
  const out: SavedWordsStore = {};
  for (const [l2, records] of Object.entries(server)) {
    out[l2] = records.map(record => toLocalMeta(record, l2));
  }
  return out;
}

interface SavedWordsContextValue {
  savedWords: SavedWordsStore;
  loaded: boolean;
  /** True once the authenticated row-API hydration completed (or failed). */
  cloudHydrated: boolean;
  /** Only an owner-confirmed hydration yields a reliable collection total. */
  collectionCountReady: boolean;
  metadataOwnerScope: string | null;
  saveWord: (l2Code: string, meta: SavedWordMeta) => Promise<void>;
  rememberEntrySnapshot: (l2: string, id: string, snapshot: SavedEntrySnapshot) => void;
  removeWord: (l2Code: string, wordId: string) => Promise<void>;
  hasWord: (l2Code: string, wordId: string) => boolean;
  clearAll: (l2Code: string) => void;
  refreshEntry: (l2Code: string, wordId: string, l1Code: string) => Promise<void>;
  /** wordIds with a pending (unsynced) saved-word PUT — passed to the SRS
   *  reconciler as protectedWordIds so it never deletes cards for words that
   *  were just saved offline but haven't reached the server yet. */
  getPendingPutWordIds: (l2Code?: string) => Promise<string[]>;
}

const SavedWordsContext = createContext<SavedWordsContextValue | null>(null);

export function SavedWordsProvider({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const { getSavedWords: fetchSavedWordRows, rememberEntrySnapshot: persistEntrySnapshot } = useSavedWordApi();
  const [savedWords, setSavedWords] = useState<SavedWordsStore>({});
  const liveWordsRef = useRef(savedWords);
  const activeUserRef = useRef(user?.id);
  activeUserRef.current = user?.id;
  liveWordsRef.current = savedWords;
  const [loaded, setLoaded] = useState(false);
  const [cloudHydrated, setCloudHydrated] = useState(false);
  const hydratedUserId = useRef<string | null>(null);
  const collectionCountOwner = useRef<string | null>(null);
  const prevUserIdRef = useRef<string | null | undefined>(undefined);
  const lastQueuedSnapshot = useRef<SavedWordsStore>(savedWords);

  // Keep full-library JSON serialization out of React state updates.
  useEffect(() => {
    if (!loaded || loading || !user || prevUserIdRef.current !== user.id ||
        savedWords === lastQueuedSnapshot.current) return;
    lastQueuedSnapshot.current = savedWords;
    savedWordBackup.schedule({ owner: user.id, words: savedWords });
  }, [loaded, loading, savedWords, user]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') void savedWordBackup.flush();
    });
    return () => {
      subscription.remove();
      void savedWordBackup.flush();
    };
  }, []);


  // Load from SecureStore after authentication is restored.
  useEffect(() => {
    if (loaded || loading) return;
    let cancelled = false;
    (async () => {
      try {
        const owner = await SecureStore.getItemAsync(SAVED_WORDS_OWNER_KEY);
        const sameOwner = owner === null || owner === (user?.id ?? '');
        const raw = sameOwner ? await SecureStore.getItemAsync(STORAGE_KEY) : null;
        if (raw) {
          const parsed = JSON.parse(raw) as SavedWordsStore;
          if (owner === null) for (const words of Object.values(parsed)) if (Array.isArray(words)) {
            for (const word of words) delete word.entrySnapshot;
          }
          if (!cancelled) {
            lastQueuedSnapshot.current = parsed;
            setSavedWords(parsed);
          }
        }
        // Migrate the pre-Phase-2 pending-op queue into the durable outbox.
        const legacyRaw = sameOwner ? await SecureStore.getItemAsync(LEGACY_PENDING_OPS_KEY) : null;
        if (legacyRaw) {
          const legacy = JSON.parse(legacyRaw) as Array<{
            type: 'put' | 'delete';
            l2: string;
            wordId: string;
            word?: SavedLexicalItemRecord;
            updatedAt?: number;
          }>;
          if (Array.isArray(legacy)) {
            const remaining: typeof legacy = [];
            let migrated = 0;
            for (const op of legacy) {
              if (!op || !op.l2 || !op.wordId) continue;
              if (op.type === 'put' && !op.word) {
                // Unrepairable legacy op — the local word still exists and
                // will be re-queued on its next save. Don't strand it forever.
                syncLogger.logwarn('[SavedWordsContext] dropping legacy pending op without word payload:', op.l2, op.wordId);
                continue;
              }
              try {
                await enqueueSyncOp({
                  entity: 'saved_word',
                  entityId: `${op.l2}::${op.wordId}`,
                  op: op.type === 'delete' ? 'delete' : 'upsert',
                  payload: {
                    l2: op.l2,
                    wordId: op.wordId,
                    ...(op.word ? { word: op.word } : {}),
                  },
                  updatedAt: op.updatedAt ?? Date.now(),
                });
                migrated++;
              } catch (e) {
                syncLogger.logwarn('[SavedWordsContext] legacy op migration failed, keeping it for retry:', op.l2, op.wordId, (e as Error)?.message ?? e);
                remaining.push(op);
              }
            }
            if (remaining.length === 0) {
              await SecureStore.deleteItemAsync(LEGACY_PENDING_OPS_KEY);
            } else {
              await SecureStore.setItemAsync(LEGACY_PENDING_OPS_KEY, JSON.stringify(remaining));
            }
            syncLogger.log(`[SavedWordsContext] migrated ${migrated} legacy pending ops into outbox`);
          }
        }
      } catch (err) {
        syncLogger.logwarn('[SavedWordsContext] error loading from SecureStore:', err);
      } finally {
        if (!cancelled) setLoaded(true);
      }
    })();
    return () => { cancelled = true; };
  }, [loaded, loading, user?.id]);

  // ── User change (logout/login): drop the previous user's in-memory state ──
  useEffect(() => {
    if (loading) return; // auth still restoring — don't treat boot as a user change
    const prev = prevUserIdRef.current;
    const next = user?.id ?? null;
    prevUserIdRef.current = next;
    if (prev === undefined) return; // initial boot — keep locally loaded state
    if (prev !== next) {
      hydratedUserId.current = null;
      collectionCountOwner.current = null;
      setCloudHydrated(false);
      liveWordsRef.current = {};
      setSavedWords({});
    }
  }, [user?.id, loading]);

  // Hydrate from the server (after replaying pending ops)
  useEffect(() => {
    if (!user || !loaded) return;
    if (hydratedUserId.current === user.id) return;
    hydratedUserId.current = user.id;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetchSavedWordRows();
        if (cancelled) return;
        const local = storeToLocal(res.words ?? {});
        collectionCountOwner.current = user.id;
        setSavedWords(local);
      } catch (err) {
        syncLogger.logwarn('[SavedWordsContext] Hydration failed:', err);
      } finally {
        if (!cancelled) setCloudHydrated(true);
      }
    })();
    return () => { cancelled = true; };
  }, [user, loaded, fetchSavedWordRows]);

  // Sync reports the exact changed key. Avoid scanning the entire SQLite
  // cache and rebuilding every reader paragraph for our own echoed saves.
  useEffect(() => {
    if (!user?.id) return;
    let active = true;
    const unsub = subscribeEntity('saved_word', async (entityId) => {
      try {
        const row = await getEntityCacheRow('saved_word', entityId);
        if (!row || !active) return;
        const separator = entityId.indexOf('::');
        if (separator <= 0) return;
        const l2 = entityId.slice(0, separator);
        const id = entityId.slice(separator + 2);
        const word: SavedLexicalItemRecord | undefined = row.deleted_at == null
          ? JSON.parse(row.payload).word : undefined;
        if (row.deleted_at == null && word?.id !== id) return;
        setSavedWords(prev => {
          const list = prev[l2] ?? [];
          const exists = list.some(item => item.id === id);
          if (word && exists) {
            const incoming = resolveSavedEntrySnapshot(id, l2, word.entrySnapshot);
            const current = list.find(item => item.id === id);
            if (!incoming || current?.entrySnapshot) return prev;
            return { ...prev, [l2]: list.map(item => item.id === id ? { ...item, entrySnapshot: incoming } : item) };
          }
          if (!!word === exists) return prev;
          return { ...prev, [l2]: word
            ? [...list, toLocalMeta(word, l2)]
            : list.filter(item => item.id !== id) };
        });
      } catch (e) {
        syncLogger.logwarn('[SavedWordsContext] pull merge failed:', e);
      }
    });
    return () => { active = false; unsub(); };
  }, [user?.id]);

  const queueRowOp = useCallback(async (op: {
    type: 'put' | 'delete';
    l2: string;
    wordId: string;
    word?: SavedLexicalItemRecord;
    updatedAt?: number;
  }) => {
    if (!user) return;
    syncLogger.log(`[SavedWordsContext] enqueue ${op.type} saved_word ${op.l2}::${op.wordId}`);
    await enqueueSyncOp({
      entity: 'saved_word',
      entityId: `${op.l2}::${op.wordId}`,
      op: op.type === 'delete' ? 'delete' : 'upsert',
      payload: {
        l2: op.l2,
        wordId: op.wordId,
        ...(op.word ? { word: op.word } : {}),
      },
      updatedAt: op.updatedAt ?? Date.now(),
    }).catch((e) => {
      syncLogger.logwarn('[SavedWordsContext] enqueue failed:', e);
    });
  }, [user]);

  const saveWord = useCallback((l2Code: string, meta: SavedWordMeta) => {
    const savedAt = new Date().toISOString();
    // Preserve both the dictionary head and the tapped spelling across hydration.
    const saved = {
      ...meta, savedAt,
      forms: [...new Set([meta.head, ...(meta.forms ?? [])].filter((form): form is string => !!form))],
    };
    const langWords=liveWordsRef.current[l2Code]??[];
    const existing=langWords.find(w=>w.id===meta.id);
    const now=Date.now();
    const instances=mergeMobileOccurrences(existing?.instances,existing?.context as SavedWordContext|undefined,existing?.date??Date.parse(existing?.savedAt??savedAt),saved.instances,saved.context as SavedWordContext|undefined,now);
    const merged:SavedWordMeta={
      ...existing,...saved,
      savedAt:existing?.savedAt??savedAt,date:existing?.date??saved.date??now,
      forms:[...new Set([...(existing?.forms??[]),...saved.forms])],
      context:saved.context??existing?.context,instances,
      entrySnapshot:saved.entrySnapshot??existing?.entrySnapshot,
    };
    const next={...liveWordsRef.current,[l2Code]:existing?langWords.map(w=>w.id===meta.id?merged:w):appendSavedWord(langWords, merged)};
    liveWordsRef.current=next;
    setSavedWords(next);
    return queueRowOp({type:'put',l2:l2Code,wordId:meta.id,word:toServerRecord(merged),updatedAt:now});
  }, [queueRowOp]);

  const snapshotRequests = useRef(new Set<string>());
  const rememberEntrySnapshot = useCallback((l2: string, id: string, snapshot: SavedEntrySnapshot) => {
    const valid = resolveSavedEntrySnapshot(id, l2, snapshot);
    const current = liveWordsRef.current[l2]?.find(word => word.id === id);
    const owner = activeUserRef.current;
    const key = owner + '\0' + l2 + '\0' + id;
    if (!valid || !current || current.entrySnapshot || !owner || !cloudHydrated ||
        hydratedUserId.current !== owner || snapshotRequests.current.has(key)) return;
    snapshotRequests.current.add(key);
    void persistEntrySnapshot(l2, id, valid).then(res => {
      if (activeUserRef.current !== owner) return;
      const confirmed = resolveSavedEntrySnapshot(id, l2, res.entrySnapshot);
      if (!confirmed || !liveWordsRef.current[l2]?.some(word => word.id === id)) return;
      setSavedWords(prev => ({ ...prev, [l2]: (prev[l2] ?? []).map(word => word.id === id && !word.entrySnapshot ? { ...word, entrySnapshot: confirmed } : word) }));
    }).catch(() => {}).finally(() => snapshotRequests.current.delete(key));
  }, [persistEntrySnapshot, cloudHydrated]);

  const removeWord = useCallback((l2Code: string, wordId: string) => {
    liveWordsRef.current = { ...liveWordsRef.current, [l2Code]: (liveWordsRef.current[l2Code] ?? []).filter(w => w.id !== wordId) };
    // Diagnostic at LOG_LEVEL=3, paired with the saved-word card's mount /
    // unmount lines: unsaving must not remount the cards below it.
    log('[SavedWords] remove start', { l2Code, wordId });
    setSavedWords((prev) => {
      const next = { ...prev, [l2Code]: (prev[l2Code] ?? []).filter((w) => w.id !== wordId) };
      return next;
    });
    return queueRowOp({ type: 'delete', l2: l2Code, wordId, updatedAt: Date.now() });
  }, [queueRowOp]);

  const hasWord = useCallback((l2Code: string, wordId: string): boolean => {
    return (savedWords[l2Code] ?? []).some((w) => w.id === wordId);
  }, [savedWords]);

  const clearAll = useCallback((l2Code: string) => {
    liveWordsRef.current = { ...liveWordsRef.current, [l2Code]: [] };
    const current = savedWords[l2Code] ?? [];
    setSavedWords((prev) => {
      const next = { ...prev, [l2Code]: [] };
      return next;
    });
    for (const w of current) {
      void queueRowOp({ type: 'delete', l2: l2Code, wordId: w.id, updatedAt: Date.now() });
    }
  }, [queueRowOp, savedWords]);

  /** wordIds with a pending (unsynced) saved-word PUT. Reads the durable outbox,
   *  which holds only `pending`/`error` rows (never synced ones), so it is
   *  exactly the set of words whose save hasn't reached the server yet. */
  const getPendingPutWordIds = useCallback(async (l2Code?: string) => {
    try {
      const rows = await listOutbox();
      return rows
        .filter((r) => r.entity === 'saved_word' && r.op === 'upsert')
        .map((r) => r.entity_id)
        .filter((entityId) => {
          const sep = entityId.indexOf('::');
          if (sep < 0) return false;
          return !l2Code || entityId.slice(0, sep) === l2Code;
        })
        .map((entityId) => entityId.slice(entityId.indexOf('::') + 2));
    } catch (e) {
      syncLogger.logwarn('[SavedWordsContext] getPendingPutWordIds failed:', e);
      return [];
    }
  }, []);

  const refreshEntry = useCallback(async (l2Code: string, wordId: string, l1Code: string) => {
    const words = savedWords[l2Code] ?? [];
    const existing = words.find((w) => w.id === wordId);
    if (!existing) return;
    const decomposed = decomposeWordId(wordId, l2Code);
    // Only skip re-enrichment when the cached entry is the exact saved entry.
    // A mismatched canonicalEntry (e.g. an EDICT fallback for an LLM-saved
    // word) makes the review back side show an entry as "not saved".
    const canonicalMatches =
      !!existing.canonicalEntry && isSameEntryId(wordId, existing.canonicalEntry.id, l2Code);
    const hasExactEntry = (canonicalMatches && (!existing.canonicalEntryL1 || existing.canonicalEntryL1 === l1Code || isOfflineModeEnabled())) || !!existing.llmEntry;
    if (existing.head && hasExactEntry) return;
    if (existing.unresolvable && isOfflineModeEnabled()) return;

    const baseL2 = l2Code.split('-')[0];
    const scopedId = decomposed?.id ?? wordId;
    const dictId = decomposed?.dict ?? '';
    log('[SavedWordsContext] entry enrichment start', {
      l2Code,
      wordId,
      l1Code,
      decomposed,
      baseL2,
      scopedId,
      dictId,
      offlineMode: isOfflineModeEnabled(),
      unresolvable: existing.unresolvable,
    });

    const applyEntry = (entry: DictionaryEntry | null, unresolvable: boolean, entryL1 = l1Code, recovered = false) => {
      // Warm the shared ID cache so the word detail page (and any other
      // entry page) opens instantly from this saved word without re-fetching
      // /dictionary/entry. Cache under both the full l2 code and its base so
      // lookups by either key hit (mirrors the vocab search page).
      if (entry) {
        setCachedEntryById(l2Code, entry);
        const base = l2Code.split('-')[0];
        if (base !== l2Code) setCachedEntryById(base, entry);
      }
      setSavedWords((prev) => {
        const updated = { ...prev };
        updated[l2Code] = (prev[l2Code] ?? []).map((w) =>
          w.id === wordId
            ? {
                ...w,
                ...(entry
                  ? {
                      head: entry.head,
                      dictionaryId: entry.dictionary?.id ?? dictId,
                      entryId: entry.id ?? scopedId,
                      canonicalEntry: entry,
                      canonicalEntryL1: entryL1,
                      canonicalEntryRecovered: recovered,
                    }
                  : {}),
                unresolvable,
              }
            : w,
        );
        return updated;
      });
    };

    // 1. Offline dictionary first — works in airplane mode and avoids the
    //    network round-trip for downloaded languages.
    try {
      const offline = await getOfflineEntryById(baseL2, scopedId);
      if (offline && isSameEntryId(wordId, offline.id, baseL2)) {
        log('[SavedWordsContext] offline entry hit — l2:', baseL2, 'wordId:', wordId, 'head:', offline.head);
        applyEntry(offline, false);
        return;
      }
    } catch { /* no offline dict / corrupt — try network */ }

    // 2. Network (skip entirely in Offline Mode; the gate would reject it).
    if (isOfflineModeEnabled()) {
      const snapshot = resolveSavedEntrySnapshot(wordId, baseL2, existing.entrySnapshot);
      applyEntry(snapshot?.entry ?? null, !snapshot, snapshot?.l1 ?? l1Code, snapshot?.recovered);
      return;
    }
    try {
      const { apiClient } = await import('@langplayer/api-client');
      const baseURL = apiClient.instance.defaults.baseURL;
      try {
        if (decomposed) {
          // The endpoint takes query params, not path segments. Using the old
          // path form 404'd, leaving every saved-word card stuck on its spinner.
          const res = await apiClient.get('/dictionary/entry', {
            params: { l2: baseL2, dict: dictId, id: scopedId, l1: l1Code },
          });
          const entry = (res as any)?.entry as DictionaryEntry | undefined;
          log('[SavedWordsContext] entry enrichment response', {
            wordId,
            baseURL,
            ok: !!entry,
            entryId: entry?.id,
            head: entry?.head,
            kind: (entry as any)?.kind,
          });
          if (entry && isSameEntryId(wordId, entry.id, baseL2)) {
            const snapshot = createSavedEntrySnapshot(wordId, baseL2, l1Code, entry);
            if (snapshot) rememberEntrySnapshot(l2Code, wordId, snapshot);
            applyEntry(entry.id === wordId ? entry : { ...entry, id: wordId }, false);
            return;
          }
        }
      } catch (e) {
        logwarn(
          '[SavedWordsContext] entry enrichment failed — l2:',
          l2Code,
          'wordId:',
          wordId,
          'error:',
          (e as Error)?.message ?? e,
          'details:',
          (e as any)?.details ?? null,
        );
      }

      const snapshot = resolveSavedEntrySnapshot(wordId, baseL2, existing.entrySnapshot);
      if (snapshot) {
        applyEntry(snapshot.entry, false, snapshot.l1, snapshot.recovered);
        return;
      }
      const popup = findSavedLlmPopupQuery(wordId, baseL2, existing);
      if (popup) {
        try {
          const response = await apiClient.post('/dictionary/lookup', { ...popup, l2: baseL2, l1: l1Code });
          const restored = (response as { results?: DictionaryEntry[] }).results?.find(entry =>
            entry.dictionary?.id === 'llm' && isSameEntryId(wordId, entry.id, baseL2));
          if (restored) {
            const saved = createSavedEntrySnapshot(wordId, baseL2, l1Code, restored, true);
            if (saved) rememberEntrySnapshot(l2Code, wordId, saved);
            applyEntry(restored.id === wordId ? restored : { ...restored, id: wordId }, false, l1Code, true);
            return;
          }
        } catch { /* continue exact-only fallback */ }
      }

      // Legacy/unrecognized IDs (e.g. LLM words saved without the `llm-`
      // prefix) — find the entry by its head form, matching web's fallback.
      if (existing.head) {
        try {
          const lookupRes = await apiClient.post('/dictionary/lookup', {
            text: existing.head,
            l2: baseL2,
            l1: l1Code,
          });
          const results = (lookupRes as any)?.results as DictionaryEntry[] | undefined;
          const fallbackEntry =
            results?.find((e) => isSameEntryId(wordId, e.id, baseL2)) ?? null;
          log('[SavedWordsContext] entry enrichment fallback response', {
            wordId,
            baseURL,
            ok: !!fallbackEntry,
            entryId: fallbackEntry?.id,
            head: fallbackEntry?.head,
            kind: (fallbackEntry as any)?.kind,
          });
          if (fallbackEntry) {
            const snapshot = createSavedEntrySnapshot(wordId, baseL2, l1Code, fallbackEntry);
            if (snapshot) rememberEntrySnapshot(l2Code, wordId, snapshot);
            applyEntry(fallbackEntry, false);
            return;
          }
        } catch (e) {
          logwarn(
            '[SavedWordsContext] entry enrichment fallback failed — l2:',
            l2Code,
            'wordId:',
            wordId,
            'head:',
            existing.head,
            'error:',
            (e as Error)?.message ?? e,
            'details:',
            (e as any)?.details ?? null,
          );
        }
      }
    } catch (e) {
      logwarn(
        '[SavedWordsContext] entry enrichment setup failed — l2:',
        l2Code,
        'wordId:',
        wordId,
        'error:',
        (e as Error)?.message ?? e,
      );
    }
    // Unresolvable — stop the spinner rather than hanging forever.
    applyEntry(null, true);
  }, [savedWords, rememberEntrySnapshot]);

  const collectionCountReady = Boolean(loaded && !loading && user?.id && prevUserIdRef.current === user.id && collectionCountOwner.current === user.id);

  const metadataOwnerScope = loaded && !loading && prevUserIdRef.current === (user?.id ?? null)
    ? user?.id ? 'account:' + user.id : 'anonymous' : null;
  return (
    <SavedWordsContext.Provider value={{ savedWords, loaded, cloudHydrated, collectionCountReady, metadataOwnerScope, saveWord, rememberEntrySnapshot, removeWord, hasWord, clearAll, refreshEntry, getPendingPutWordIds }}>
      {children}
    </SavedWordsContext.Provider>
  );
}

export function useSavedWordsContext(): SavedWordsContextValue {
  const ctx = useContext(SavedWordsContext);
  if (!ctx) {
    throw new Error('useSavedWordsContext must be used within a SavedWordsProvider');
  }
  return ctx;
}
