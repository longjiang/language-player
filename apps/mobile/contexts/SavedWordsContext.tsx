import React, { createContext, useContext, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { useAuth } from './AuthContext';
import { useSavedWordApi } from '@langplayer/api-client';
import {
  decomposeWordId,
  isSameEntryId,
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
import { savedWordBackup, SAVED_WORDS_KEY as STORAGE_KEY } from '@/lib/saved-word-backup';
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
    forms,
    date,
    context: meta.context as SavedWordContext | undefined,
  };
}

/** Map a server SavedLexicalItemRecord back to a mobile SavedWordMeta. */
function toLocalMeta(record: SavedLexicalItemRecord): SavedWordMeta {
  return {
    id: record.id,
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
    out[l2] = records.map(toLocalMeta);
  }
  return out;
}

interface SavedWordsContextValue {
  savedWords: SavedWordsStore;
  loaded: boolean;
  /** True once the authenticated row-API hydration completed (or failed). */
  cloudHydrated: boolean;
  saveWord: (l2Code: string, meta: SavedWordMeta) => Promise<void>;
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
  const { getSavedWords: fetchSavedWordRows } = useSavedWordApi();
  const [savedWords, setSavedWords] = useState<SavedWordsStore>({});
  const [loaded, setLoaded] = useState(false);
  const [cloudHydrated, setCloudHydrated] = useState(false);
  const hydratedUserId = useRef<string | null>(null);
  const prevUserIdRef = useRef<string | null | undefined>(undefined);
  const lastQueuedSnapshot = useRef<SavedWordsStore>(savedWords);

  // Keep full-library JSON serialization out of React state updates.
  useEffect(() => {
    if (!loaded || loading || !user || prevUserIdRef.current !== user.id ||
        savedWords === lastQueuedSnapshot.current) return;
    lastQueuedSnapshot.current = savedWords;
    savedWordBackup.schedule(savedWords);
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


  // Load from SecureStore on mount
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const raw = await SecureStore.getItemAsync(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as SavedWordsStore;
          if (!cancelled) {
            lastQueuedSnapshot.current = parsed;
            setSavedWords(parsed);
          }
        }
        // Migrate the pre-Phase-2 pending-op queue into the durable outbox.
        const legacyRaw = await SecureStore.getItemAsync(LEGACY_PENDING_OPS_KEY);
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
  }, []);

  // ── User change (logout/login): drop the previous user's in-memory state ──
  useEffect(() => {
    if (loading) return; // auth still restoring — don't treat boot as a user change
    const prev = prevUserIdRef.current;
    const next = user?.id ?? null;
    prevUserIdRef.current = next;
    if (prev === undefined) return; // initial boot — keep locally loaded state
    if (prev !== next) {
      hydratedUserId.current = null;
      setCloudHydrated(false);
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
          if (!!word === exists) return prev;
          return { ...prev, [l2]: word
            ? [...list, toLocalMeta(word)]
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
    setSavedWords((prev) => {
      const langWords = prev[l2Code] ?? [];
      if (langWords.some((w) => w.id === meta.id)) return prev;
      const next = { ...prev, [l2Code]: [...langWords, saved] };
      return next;
    });
    return queueRowOp({ type: 'put', l2: l2Code, wordId: meta.id, word: toServerRecord(saved), updatedAt: Date.now() });
  }, [queueRowOp]);

  const removeWord = useCallback((l2Code: string, wordId: string) => {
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
    const hasExactEntry = canonicalMatches || !!existing.llmEntry;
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

    const applyEntry = (entry: DictionaryEntry | null, unresolvable: boolean) => {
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
      if (offline) {
        log('[SavedWordsContext] offline entry hit — l2:', baseL2, 'wordId:', wordId, 'head:', offline.head);
        applyEntry(offline, false);
        return;
      }
    } catch { /* no offline dict / corrupt — try network */ }

    // 2. Network (skip entirely in Offline Mode; the gate would reject it).
    if (isOfflineModeEnabled()) {
      applyEntry(null, true);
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
          if (entry) {
            applyEntry(entry, false);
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
            results?.find((e) => e.match_type === 'exact') ?? results?.[0] ?? null;
          log('[SavedWordsContext] entry enrichment fallback response', {
            wordId,
            baseURL,
            ok: !!fallbackEntry,
            entryId: fallbackEntry?.id,
            head: fallbackEntry?.head,
            kind: (fallbackEntry as any)?.kind,
          });
          if (fallbackEntry) {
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
  }, [savedWords]);

  return (
    <SavedWordsContext.Provider value={{ savedWords, loaded, cloudHydrated, saveWord, removeWord, hasWord, clearAll, refreshEntry, getPendingPutWordIds }}>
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
