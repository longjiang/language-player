/**
 * SavedWordsProvider — React context for saved words in the extension.
 *
 * Mirrors the web app's useSavedWordsContext() but backed by the extension's
 * auth module and the Supabase row API through Flask (SPEC-034). Words are
 * highlighted in the transcript and can be saved/removed from the dictionary
 * card.
 *
 * SPEC-135 EXT-6/EXT-7:
 *  - Saves are optimistic AND durable. A failed PUT/DELETE is kept in a
 *    pending-op queue (shared `@langplayer/utils` helpers), persisted in
 *    `chrome.storage.local`, and retried until it reaches the server — a
 *    flaky connection can no longer silently lose a save.
 *  - The last loaded store is cached per user + L2 and hydrated before the
 *    network fetch, so highlights and quick glosses survive an offline start.
 *  - Every successful write bumps a `savedWordsRevision` storage key. All
 *    contexts (side panel, dictionary iframe, page content script) listen for
 *    it, so a save/unsave appears on the reading surfaces without a reload.
 */

import React, {
  createContext, useContext, useEffect, useState, useCallback, useMemo, useRef,
} from 'react';
import type { SavedLexicalItemRecord, SavedLexicalItemStore } from '@langplayer/shared';
import {
  enqueuePendingOp,
  pendingOpKey,
  reducePendingOps,
  type PendingSavedWordOp,
} from '@langplayer/utils';
import { fetchSavedWords, putSavedWord, deleteSavedWord } from '../saved-words';
import { getAuthState } from '../auth';
import { buildSavedWordMaps } from '../quick-gloss';
import { log, logwarn } from '../i18n';

// ── Storage keys / timings ─────────────────────────────────────────────────

const STORE_CACHE_PREFIX = 'lpv_saved_words_cache:';
const QUEUE_KEY = 'lpv_saved_word_queue_v1';
/** Bumped after every successful server write so other contexts refetch. */
const REVISION_KEY = 'savedWordsRevision';
const FLUSH_RETRY_MS = 10_000;
const RELOAD_DEBOUNCE_MS = 350;
const STORE_CACHE_WRITE_DEBOUNCE_MS = 150;

interface CachedStore {
  userId: string;
  l2: string;
  store: SavedLexicalItemStore;
  updatedAt: number;
}

function storeCacheKey(l2?: string): string {
  return `${STORE_CACHE_PREFIX}${l2 ?? '*'}`;
}

async function readCachedStore(l2?: string): Promise<CachedStore | null> {
  try {
    const stored = await chrome.storage.local.get(storeCacheKey(l2));
    const value = stored?.[storeCacheKey(l2)] as CachedStore | undefined;
    if (value && typeof value === 'object' && typeof value.userId === 'string') {
      return value;
    }
  } catch {
    // Storage is best-effort.
  }
  return null;
}

async function writeCachedStore(
  userId: string,
  l2: string | undefined,
  store: SavedLexicalItemStore,
): Promise<void> {
  try {
    await chrome.storage.local.set({
      [storeCacheKey(l2)]: { userId, l2: l2 ?? '*', store, updatedAt: Date.now() } satisfies CachedStore,
    });
  } catch {
    // Storage is best-effort.
  }
}

async function clearCachedStore(l2?: string): Promise<void> {
  try {
    await chrome.storage.local.remove(storeCacheKey(l2));
  } catch {
    // Storage is best-effort.
  }
}

async function readQueue(): Promise<PendingSavedWordOp[]> {
  try {
    const stored = await chrome.storage.local.get(QUEUE_KEY);
    const value = stored?.[QUEUE_KEY];
    return Array.isArray(value) ? (value as PendingSavedWordOp[]) : [];
  } catch {
    return [];
  }
}

async function writeQueue(queue: PendingSavedWordOp[]): Promise<void> {
  try {
    if (queue.length === 0) await chrome.storage.local.remove(QUEUE_KEY);
    else await chrome.storage.local.set({ [QUEUE_KEY]: queue });
  } catch {
    // Storage is best-effort.
  }
}

/** Bump the cross-context saved-words revision. Returns the value written so
 *  the writer can ignore its own `storage.onChanged` echo. */
function bumpSavedWordsRevision(): string {
  const revision = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    chrome.storage.local.set({ [REVISION_KEY]: revision }).catch(() => {});
  } catch {
    // Storage is best-effort.
  }
  return revision;
}

// ── Context ────────────────────────────────────────────────────────────────

interface SavedWordsContextValue {
  /** All saved words, keyed by L2 language code. */
  savedWords: SavedLexicalItemStore;
  /** Set of lowercased word forms for quick lookup (e.g., highlighting). */
  savedFormSet: Set<string>;
  /** Surface form → the dictionary entry id the user saved. A form can match
   *  several saved entries; the most-recently-saved entry wins (apps/web
   *  savedWordIdByForm). Used to render the saved entry's quick gloss. */
  savedWordIdByForm: Map<string, string>;
  /** Whether we're currently loading from the server. */
  loading: boolean;
  /** Save a word and sync to the server. */
  saveWord: (l2Code: string, record: SavedLexicalItemRecord) => Promise<void>;
  /** Remove a saved word and sync to the server. */
  removeSavedWord: (l2Code: string, id: string) => Promise<void>;
  /** Whether the user is authenticated. */
  isLoggedIn: boolean;
}

const SavedWordsContext = createContext<SavedWordsContextValue>({
  savedWords: {},
  savedFormSet: new Set(),
  savedWordIdByForm: new Map(),
  loading: false,
  saveWord: async () => {},
  removeSavedWord: async () => {},
  isLoggedIn: false,
});

export const useSavedWords = () => useContext(SavedWordsContext);

// ── Provider ───────────────────────────────────────────────────────────────

interface SavedWordsProviderProps {
  children: React.ReactNode;
  /** Current L2 code. When set, only that language's words are loaded
   *  (SPEC-062 Phase 3 — don't download the user's whole vocabulary store
   *  on every transcript mount). */
  l2Code?: string;
}

export const SavedWordsProvider: React.FC<SavedWordsProviderProps> = ({ children, l2Code }) => {
  const [savedWords, setSavedWords] = useState<SavedLexicalItemStore>({});
  const [loading, setLoading] = useState(true);
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  /** True once the initial fetch completes (success or failure). Prevents
   *  saving before we know the server state, which would overwrite all words. */
  const [loaded, setLoaded] = useState(false);

  const mountedRef = useRef(true);
  /** Invalidates in-flight fetches when auth or L2 changes. */
  const loadGenRef = useRef(0);
  /** Last user whose words are in state; token-only storage changes are
   *  ignored so an automatic refresh doesn't trigger a redundant refetch. */
  const lastUserIdRef = useRef<string | null>(null);
  const initialLoadRef = useRef(true);
  /** Queue flush state (SPEC-135 EXT-6). */
  const flushingRef = useRef(false);
  const flushAgainRef = useRef(false);
  const flushRef = useRef<(() => Promise<void>) | null>(null);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Own revision value, so the writer ignores its own storage echo. */
  const lastBumpedRevisionRef = useRef<string | null>(null);
  const reloadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const applyRecord = useCallback((l2: string, record: SavedLexicalItemRecord) => {
    setSavedWords((prev) => {
      const list = [...(prev[l2] ?? [])];
      const index = list.findIndex((w) => w.id === record.id);
      if (index >= 0) list[index] = record;
      else list.push(record);
      return { ...prev, [l2]: list };
    });
  }, []);

  const loadStore = useCallback(async (userId?: string) => {
    const gen = ++loadGenRef.current;
    const expectedUserId = userId ?? lastUserIdRef.current;

    // Hydrate the cached store first so an offline/flaky start still renders
    // the learner's highlights and quick glosses (SPEC-135 EXT-6).
    try {
      const cached = await readCachedStore(l2Code);
      if (
        cached
        && (!expectedUserId || cached.userId === expectedUserId)
        && mountedRef.current
        && gen === loadGenRef.current
      ) {
        setSavedWords(cached.store);
        setLoaded(true);
        setLoading(false);
        log('[LP Extension] saved words hydrated from cache', {
          l2: l2Code,
          words: Object.values(cached.store).flat().length,
        });
      }
    } catch {
      // Fall through to the network fetch.
    }

    try {
      const store = await fetchSavedWords(l2Code);
      if (
        mountedRef.current
        && gen === loadGenRef.current
        && (!expectedUserId || lastUserIdRef.current === expectedUserId)
      ) {
        setSavedWords(store);
        const uid = expectedUserId ?? lastUserIdRef.current;
        if (uid) await writeCachedStore(uid, l2Code, store);
      }
    } catch {
      // fetchSavedWords already logs the error; keep the hydrated/empty state.
    }
    if (mountedRef.current && gen === loadGenRef.current) {
      setLoaded(true);
      setLoading(false);
    }
  }, [l2Code]);

  const resetStore = useCallback(() => {
    loadGenRef.current += 1;
    setSavedWords({});
    setLoaded(true);
    setLoading(false);
  }, []);

  const scheduleFlush = useCallback((delay = 0) => {
    if (retryTimerRef.current) return;
    retryTimerRef.current = setTimeout(() => {
      retryTimerRef.current = null;
      void flushRef.current?.();
    }, delay);
  }, []);

  /**
   * Replay the persisted pending-op queue against the row API, oldest first.
   * Stops at the first failure and retries in 10 s; a success updates the
   * local record with the server-merged form/instance set.
   */
  const flushQueue = useCallback(async () => {
    if (flushingRef.current) {
      flushAgainRef.current = true;
      return;
    }
    flushingRef.current = true;
    let failed = false;
    let flushed = 0;
    try {
      let queue = await readQueue();
      const ops = reducePendingOps(queue);
      if (ops.length === 0) return;

      log('[LP Extension] saved-word queue flush start', { ops: ops.length });
      for (const op of ops) {
        try {
          if (op.type === 'put' && op.word) {
            const merged = await putSavedWord(op.l2, op.word);
            if (!merged) throw new Error('put failed');
            applyRecord(op.l2, merged);
          } else {
            const ok = await deleteSavedWord(op.l2, op.wordId);
            if (!ok) throw new Error('delete failed');
          }
          queue = queue.filter((q) => pendingOpKey(q) !== pendingOpKey(op));
          await writeQueue(queue);
          flushed += 1;
        } catch {
          failed = true;
          logwarn('[LP Extension] saved-word queue flush failed; retrying in 10s', {
            op: op.type,
            l2: op.l2,
            id: op.wordId,
            remaining: queue.length,
          });
          scheduleFlush(FLUSH_RETRY_MS);
          break;
        }
      }
    } finally {
      flushingRef.current = false;
    }

    if (!failed && flushed > 0) {
      log('[LP Extension] saved-word queue flushed', { ops: flushed });
      lastBumpedRevisionRef.current = bumpSavedWordsRevision();
    }
    if (flushAgainRef.current) {
      flushAgainRef.current = false;
      scheduleFlush(0);
    }
  }, [applyRecord, scheduleFlush]);

  useEffect(() => {
    flushRef.current = flushQueue;
  }, [flushQueue]);

  const scheduleReload = useCallback(() => {
    if (reloadTimerRef.current) clearTimeout(reloadTimerRef.current);
    reloadTimerRef.current = setTimeout(() => {
      reloadTimerRef.current = null;
      const uid = lastUserIdRef.current;
      if (uid) void loadStore(uid);
    }, RELOAD_DEBOUNCE_MS);
  }, [loadStore]);

  // Load saved words on mount (if logged in)
  useEffect(() => {
    mountedRef.current = true;
    initialLoadRef.current = true;
    let cancelled = false;
    (async () => {
      try {
        const auth = await getAuthState();
        if (!mountedRef.current || cancelled) return;
        const userId = auth?.userId ?? null;
        lastUserIdRef.current = userId;
        setIsLoggedIn(!!auth);
        if (auth) {
          // Replay queued writes before reading the server, so the fetch sees
          // (or is superseded by) the learner's own offline changes.
          await flushQueue();
          if (!mountedRef.current || cancelled) return;
          await loadStore(userId);
        } else {
          resetStore();
        }
      } catch {
        if (mountedRef.current && !cancelled) resetStore();
      } finally {
        if (mountedRef.current && !cancelled) initialLoadRef.current = false;
      }
    })();
    return () => {
      cancelled = true;
      mountedRef.current = false;
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      if (reloadTimerRef.current) {
        clearTimeout(reloadTimerRef.current);
        reloadTimerRef.current = null;
      }
    };
  }, [flushQueue, loadStore, resetStore]);

  // React to login/logout and to saved-word writes from ANY extension context
  // (side panel, dictionary iframe, page content script) — SPEC-135 EXT-7.
  useEffect(() => {
    const onChange = (changes: { [key: string]: chrome.storage.StorageChange }, area: string) => {
      if (area !== 'local') return;

      if (changes[REVISION_KEY]) {
        const value = changes[REVISION_KEY].newValue as string | undefined;
        if (value && value === lastBumpedRevisionRef.current) return;
        log('[LP Extension] saved words changed in another context — reloading', { revision: value });
        scheduleReload();
      }

      if (!changes.lpv_auth) return;
      if (initialLoadRef.current) return;

      const auth = changes.lpv_auth.newValue;
      const userId = auth?.userId ?? null;

      // A refresh only rotates the token pair; the same user's words are
      // already loaded, so don't clear state or refetch.
      if (userId && userId === lastUserIdRef.current) {
        setIsLoggedIn(true);
        return;
      }

      // Auth user (or login/logout state) changed: invalidate any in-flight
      // fetch from the previous user before starting the new one.
      loadGenRef.current += 1;
      lastUserIdRef.current = userId;
      setIsLoggedIn(!!auth);
      if (auth) {
        setSavedWords({});
        setLoaded(false);
        setLoading(true);
        void (async () => {
          await flushQueue();
          await loadStore(userId);
        })();
      } else {
        resetStore();
        void clearCachedStore(l2Code);
      }
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, [flushQueue, loadStore, resetStore, scheduleReload, l2Code]);

  // Refetch when the transcript language changes (same user, new L2).
  useEffect(() => {
    if (initialLoadRef.current) return;
    if (!lastUserIdRef.current) return;
    setSavedWords({});
    setLoaded(false);
    setLoading(true);
    loadStore(lastUserIdRef.current ?? undefined);
  }, [l2Code, loadStore]);

  // Keep the local store cache warm so the next mount paints before the
  // network answers (SPEC-135 EXT-6).
  useEffect(() => {
    if (!loaded) return;
    const uid = lastUserIdRef.current;
    if (!uid) return;
    const timer = setTimeout(() => {
      void writeCachedStore(uid, l2Code, savedWords);
    }, STORE_CACHE_WRITE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [savedWords, loaded, l2Code]);

  // Build the form set for quick lookup
  const savedFormSet = useMemo(() => {
    const forms = new Set<string>();
    for (const langWords of Object.values(savedWords)) {
      for (const w of langWords) {
        for (const f of w.forms) {
          forms.add(f.toLowerCase());
        }
      }
    }
    return forms;
  }, [savedWords]);

  // Build the surface-form → saved-entry-id map (most-recently-saved wins) so
  // tokens render the entry the user actually saved as the quick gloss.
  const savedWordIdByForm = useMemo(() => {
    return buildSavedWordMaps(savedWords, l2Code ?? '').savedWordIdByForm;
  }, [savedWords, l2Code]);

  const saveWord = useCallback(async (l2Code: string, record: SavedLexicalItemRecord) => {
    // Optimistic local update (server merges forms/instances idempotently)
    applyRecord(l2Code, record);

    const queue = await readQueue();
    const next = enqueuePendingOp(queue, {
      type: 'put',
      l2: l2Code,
      wordId: record.id,
      word: record,
      updatedAt: Date.now(),
    });
    await writeQueue(next);
    log('[LP Extension] saved word queued', { l2: l2Code, id: record.id, queue: next.length });
    await flushQueue();
  }, [applyRecord, flushQueue]);

  const removeSavedWord = useCallback(async (l2Code: string, id: string) => {
    // Optimistic local remove; the delete is queued so a failed request is
    // retried instead of silently resurrecting the word.
    setSavedWords((prev) => ({
      ...prev,
      [l2Code]: (prev[l2Code] ?? []).filter((w) => w.id !== id),
    }));

    const queue = await readQueue();
    const next = enqueuePendingOp(queue, {
      type: 'delete',
      l2: l2Code,
      wordId: id,
      updatedAt: Date.now(),
    });
    await writeQueue(next);
    log('[LP Extension] saved word delete queued', { l2: l2Code, id, queue: next.length });
    await flushQueue();
  }, [flushQueue]);

  return (
    <SavedWordsContext.Provider value={{ savedWords, savedFormSet, savedWordIdByForm, loading, saveWord, removeSavedWord, isLoggedIn }}>
      {children}
    </SavedWordsContext.Provider>
  );
};
