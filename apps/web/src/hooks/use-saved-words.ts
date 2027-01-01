'use client';

import { useState, useCallback, useEffect, useRef } from 'react';
import { useSession } from 'next-auth/react';
import { resolveSavedEntrySnapshot, savedOccurrenceIdentity } from '@langplayer/shared';
import type { SavedEntrySnapshot, SavedLexicalItemRecord, SavedLexicalItemStore, SavedLexicalItemInstance } from '@langplayer/shared';
import { useSavedWordApi } from '@langplayer/api-client';
import { appendSavedWord, enqueuePendingOp, flushPendingOps, type PendingSavedWordOp } from '@langplayer/utils';
import { mergeAnonymousSavedWordsEnabled } from '@/lib/saved-words-feature';
import { log, logwarn } from '@/lib/logger';

const STORAGE_KEY = 'zthSavedWords'; // match Classic for migration compatibility
const PENDING_OPS_KEY = 'zthSavedWordsPendingOps';
const STORAGE_OWNER_KEY = 'lpSavedWordsOwner';
const PENDING_OWNER_KEY = 'lpSavedWordsPendingOwner';
const ANON_MERGED_KEY = 'lpSavedWordsAnonMerged';

/** Compact per-language counts for debug logs — never logs word content. */
function storeCounts(store: SavedLexicalItemStore | undefined | null): Record<string, number> {
  if (!store || typeof store !== 'object' || Array.isArray(store)) return {};
  const counts: Record<string, number> = {};
  for (const [l2, words] of Object.entries(store)) {
    counts[l2] = Array.isArray(words) ? words.length : -1;
  }
  return counts;
}

/**
 * Hook for managing saved words (SPEC-034 row API).
 *
 * Every save/delete is a per-word PUT/DELETE on /saved-words (Supabase via
 * Flask). Local changes are optimistic + queued in localStorage; failed ops
 * are retried on the next mutation/hydration. On login the server rows replace
 * local state (optionally after a one-time anonymous-local merge).
 */
export function useSavedWords() {
  const { data: session, status } = useSession();
  const { getSavedWords: fetchSavedWordRows, putSavedWord, deleteSavedWord, rememberEntrySnapshot: persistEntrySnapshot } = useSavedWordApi();
  const mergeAnon = mergeAnonymousSavedWordsEnabled();
  const [savedWords, setSavedWords] = useState<SavedLexicalItemStore>({});
  const liveWordsRef = useRef(savedWords);
  liveWordsRef.current = savedWords;
  const [loaded, setLoaded] = useState(false);
  /** True once the authenticated row-API hydration completed (or failed). */
  const [cloudHydrated, setCloudHydrated] = useState(false);
  const [cloudRetry, setCloudRetry] = useState(0);
  const hydratedUserId = useRef<string | null>(null);
  const pendingOpsRef = useRef<PendingSavedWordOp[]>([]);
  const hydrationInFlight = useRef(false);
  const hydrationRetryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRetryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flushPendingRef = useRef<() => Promise<void>>(async () => {});
  const prevUserIdRef = useRef<string | null | undefined>(undefined);
  const sessionRef = useRef(session);
  sessionRef.current = session;

  const readLocalStore = useCallback((): SavedLexicalItemStore => {
    if (typeof window === 'undefined') return {};
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw) as SavedLexicalItemStore;
      const owner = localStorage.getItem(STORAGE_OWNER_KEY);
      const activeOwner = sessionRef.current?.user?.id ?? '';
      if (owner && owner !== activeOwner) return {};
      if (!parsed || typeof parsed !== 'object') return {};
      // Old caches have no owner marker and predate snapshots.
      if (!owner) for (const words of Object.values(parsed)) if (Array.isArray(words)) {
        for (const word of words) delete word.entrySnapshot;
      }
      return parsed;
    } catch { /* corrupted data */ }
    return {};
  }, []);

  const writeLocalStore = useCallback((words: SavedLexicalItemStore) => {
    try {
      const owner = sessionRef.current?.user?.id ?? '';
      if (localStorage.getItem(STORAGE_OWNER_KEY) !== owner) localStorage.removeItem(STORAGE_KEY);
      localStorage.setItem(STORAGE_OWNER_KEY, owner);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(words));
    } catch { /* quota exceeded — ignore */ }
  }, []);

  const loadPendingOps = useCallback((): PendingSavedWordOp[] => {
    if (typeof window === 'undefined') return [];
    try {
      const raw = localStorage.getItem(PENDING_OPS_KEY);
      if (!raw) return [];
      const owner = localStorage.getItem(PENDING_OWNER_KEY);
      if (owner !== null && owner !== (sessionRef.current?.user?.id ?? '')) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      if (owner === null) for (const op of parsed) if (op?.word) delete op.word.entrySnapshot;
      return parsed.filter(
        (op): op is PendingSavedWordOp =>
          !!op && (op.type === 'put' || op.type === 'delete')
          && typeof op.l2 === 'string' && typeof op.wordId === 'string',
      );
    } catch { /* corrupted queue — start fresh */ }
    return [];
  }, []);

  const savePendingOps = useCallback((ops: PendingSavedWordOp[]) => {
    pendingOpsRef.current = ops;
    try {
      const owner = sessionRef.current?.user?.id ?? '';
      if (localStorage.getItem(PENDING_OWNER_KEY) !== owner) localStorage.removeItem(PENDING_OPS_KEY);
      localStorage.setItem(PENDING_OWNER_KEY, owner);
      localStorage.setItem(PENDING_OPS_KEY, JSON.stringify(ops));
    } catch { /* quota exceeded — queue stays in memory */ }
  }, []);

  // ── On mount: load from localStorage (offline-first, both anonymous & authed) ──
  useEffect(() => {
    if (loaded) return;
    if (status === 'loading') return; // still loading auth state

    const parsed = readLocalStore();
    sanitizeStore(parsed);
    log('[savedWords] local store loaded', {
      status,
      l2Keys: Object.keys(parsed),
      counts: storeCounts(parsed),
      jaCount: parsed.ja?.length ?? 0,
    });
    setSavedWords(parsed);
    savePendingOps(loadPendingOps());
    setLoaded(true);
  }, [status, loaded, readLocalStore, savePendingOps, loadPendingOps]);

  // ── Auth change (logout/login/switch): drop the previous user's in-memory
  // state and force rehydration — including logout → login as the SAME user,
  // which previously skipped hydration via hydratedUserId (SPEC-062). ──
  useEffect(() => {
    const next = session?.user?.id ?? null;
    if (prevUserIdRef.current === next) return;
    const changed = prevUserIdRef.current !== undefined;
    log('[savedWords] auth change detected', {
      next,
      prev: prevUserIdRef.current,
      changed,
      hasAccessToken: Boolean((sessionRef.current?.user as any)?.accessToken),
      hasRefreshToken: Boolean((sessionRef.current?.user as any)?.refreshToken),
    });
    prevUserIdRef.current = next;
    if (changed) {
      hydratedUserId.current = null;
      setCloudHydrated(false);
      liveWordsRef.current = {};
      pendingOpsRef.current = loadPendingOps();
      setSavedWords({});
    }
  }, [session?.user?.id, loadPendingOps]);

  // ── Flush pending ops, then hydrate from the server ──
  const flushPending = useCallback(async () => {
    if (!sessionRef.current) return;
    const owner = sessionRef.current.user?.id;
    const attempted = pendingOpsRef.current;
    const guardOwner = () => {
      if (sessionRef.current?.user?.id !== owner) throw new Error('Saved words account changed');
    };
    const remaining = await flushPendingOps(attempted, {
      putSavedWord: (l2, word) => { guardOwner(); return putSavedWord(l2, word); },
      deleteSavedWord: (l2, id) => { guardOwner(); return deleteSavedWord(l2, id); },
    });
    if (sessionRef.current?.user?.id !== owner) return;
    if (remaining.length > 0) {
      logwarn('[savedWords] Pending ops remain after flush:', remaining.length);
      if (!pendingRetryTimer.current) {
        pendingRetryTimer.current = setTimeout(() => {
          pendingRetryTimer.current = null;
          void flushPendingRef.current();
        }, 10_000);
      }
    }
    savePendingOps(remaining);
  }, [putSavedWord, deleteSavedWord, savePendingOps]);
  flushPendingRef.current = flushPending;

  useEffect(() => {
    if (status === 'loading' || !loaded) return;
    if (status !== 'authenticated') return;
    const userId = session?.user?.id ?? null;
    if (!userId) return;
    if (hydratedUserId.current === userId) return;
    if (hydrationInFlight.current) return;
    hydrationInFlight.current = true;

    log('[savedWords] hydration start', {
      status,
      loaded,
      userId,
      hasAccessToken: Boolean((sessionRef.current?.user as any)?.accessToken),
      hasRefreshToken: Boolean((sessionRef.current?.user as any)?.refreshToken),
      userKeys: Object.keys((sessionRef.current?.user as any) ?? {}),
      mergeAnon,
    });

    let cancelled = false;
    (async () => {
      try {
        await flushPending();
        let res = await fetchSavedWordRows();
        if (cancelled) {
          log('[savedWords] hydration cancelled after fetch');
          return;
        }
        log('[savedWords] server response', {
          responseKeys: Object.keys(res),
          wordsType: typeof res.words,
          counts: storeCounts(res.words),
          jaCount: res.words?.ja?.length ?? 0,
        });
        let next: SavedLexicalItemStore = res.words ?? {};

        // Optional one-time merge of anonymous localStorage words into the account.
        const anonMergedKey = `${ANON_MERGED_KEY}:${userId}`;
        if (mergeAnon && typeof window !== 'undefined' && !localStorage.getItem(anonMergedKey)) {
          const local = readLocalStore();
          const toMerge = collectMissingLocalWords(next, local);
          if (toMerge.length > 0) {
            await Promise.all(toMerge.map(({ l2, word }) => putSavedWord(l2, word)));
            res = await fetchSavedWordRows();
            if (cancelled) {
              log('[savedWords] hydration cancelled after anon merge refetch');
              return;
            }
            next = res.words ?? {};
          }
          try { localStorage.setItem(anonMergedKey, '1'); } catch { /* ignore */ }
        }

        sanitizeStore(next);
        // A word with an unacked local delete must not be re-added by the
        // server fetch while the delete is still queued (SPEC-066).
        const pendingDeletes = new Set(
          pendingOpsRef.current
            .filter((op) => op.type === 'delete')
            .map((op) => `${op.l2}\u0000${op.wordId}`),
        );
        for (const [l2, words] of Object.entries(next)) {
          next[l2] = words.filter((w) => !pendingDeletes.has(`${l2}\u0000${w.id}`));
        }
        hydratedUserId.current = userId;
        log('[savedWords] hydration complete', {
          l2Keys: Object.keys(next),
          counts: storeCounts(next),
          jaCount: next.ja?.length ?? 0,
        });
        setSavedWords(next);
        writeLocalStore(next);
        if (!cancelled) setCloudHydrated(true);
      } catch (err) {
        logwarn('[savedWords] Hydration failed:', err, {
          status,
          userId,
          hasAccessToken: Boolean((sessionRef.current?.user as any)?.accessToken),
          hasRefreshToken: Boolean((sessionRef.current?.user as any)?.refreshToken),
          userKeys: Object.keys((sessionRef.current?.user as any) ?? {}),
        });
        if (!cancelled && !hydrationRetryTimer.current) {
          hydrationRetryTimer.current = setTimeout(() => {
            hydrationRetryTimer.current = null;
            setCloudRetry((n) => n + 1);
          }, 5000);
        }
      } finally {
        hydrationInFlight.current = false;
      }
    })();
    return () => { cancelled = true; };
  }, [
    status, loaded, session?.user?.id, mergeAnon,
    flushPending, fetchSavedWordRows, putSavedWord,
    readLocalStore, writeLocalStore,
    cloudHydrated, cloudRetry,
  ]);

  const persist = useCallback((words: SavedLexicalItemStore) => {
    writeLocalStore(words);
  }, [writeLocalStore]);

  const queueRowOp = useCallback((op: PendingSavedWordOp) => {
    if (!session || session.user?.id !== sessionRef.current?.user?.id) return;
    savePendingOps(enqueuePendingOp(pendingOpsRef.current, op));
    void flushPending();
  }, [session, savePendingOps, flushPending]);

  // ── Public API ──

  const saveWord = useCallback((l2Code: string, word: SavedLexicalItemRecord) => {
    setSavedWords(prev => {
      let langWords = prev[l2Code] ?? [];
      const existingIdx = langWords.findIndex(w => w.id === word.id);
      if (existingIdx >= 0) {
        const existing = langWords[existingIdx]!;
        const existingInsts = normalizeInstances(existing);
        const newInsts = normalizeInstances(word);
        const mergedInsts = mergeInstances(existingInsts,newInsts);
        langWords = langWords.slice();
        langWords[existingIdx] = {
          ...existing,
          entrySnapshot: resolveSavedEntrySnapshot(word.id, l2Code, existing.entrySnapshot) ?? resolveSavedEntrySnapshot(word.id, l2Code, word.entrySnapshot),
          instances: mergedInsts,
          forms: [...new Set([...(existing.forms ?? []), ...(word.forms ?? [])])],
          date: Math.max(existing.date ?? 0, word.date ?? 0),
          context: mergedInsts[mergedInsts.length - 1]!.context,
        };
      } else {
        if (!word.instances || word.instances.length === 0) {
          word.instances = normalizeInstances(word);
        }
        sanitizeForms(word);
        langWords = appendSavedWord(langWords, word);
      }
      const next = { ...prev, [l2Code]: langWords };
      persist(next);
      return next;
    });
    queueRowOp({ type: 'put', l2: l2Code, wordId: word.id, word, updatedAt: Date.now() });
  }, [persist, queueRowOp]);

  // Enrich an existing saved row without creating a new save occurrence.
  const snapshotRequests = useRef(new Set<string>());
  const rememberEntrySnapshot = useCallback((l2: string, id: string, snapshot: SavedEntrySnapshot) => {
    const valid = resolveSavedEntrySnapshot(id, l2, snapshot);
    const current = liveWordsRef.current[l2]?.find(word => word.id === id);
    const owner = sessionRef.current?.user?.id;
    const key = owner + '\0' + l2 + '\0' + id;
    if (!valid || !current || current.entrySnapshot || !owner || !cloudHydrated ||
        hydratedUserId.current !== owner || snapshotRequests.current.has(key)) return;
    snapshotRequests.current.add(key);
    // PATCH only enriches an existing server row, unlike a queued PUT which
    // could resurrect a word removed concurrently on another device.
    void persistEntrySnapshot(l2, id, valid).then(res => {
      if (sessionRef.current?.user?.id !== owner) return;
      const confirmed = resolveSavedEntrySnapshot(id, l2, res.entrySnapshot);
      if (!confirmed || !liveWordsRef.current[l2]?.some(word => word.id === id)) return;
      setSavedWords(prev => {
        const next = { ...prev, [l2]: (prev[l2] ?? []).map(word => word.id === id && !word.entrySnapshot ? { ...word, entrySnapshot: confirmed } : word) };
        persist(next);
        return next;
      });
    }).catch(() => {}).finally(() => snapshotRequests.current.delete(key));
  }, [persist, persistEntrySnapshot, cloudHydrated]);

  const removeSavedWord = useCallback((l2Code: string, wordId: string) => {
    liveWordsRef.current = { ...liveWordsRef.current, [l2Code]: (liveWordsRef.current[l2Code] ?? []).filter(w => w.id !== wordId) };
    setSavedWords(prev => {
      const langWords = (prev[l2Code] ?? []).filter(w => w.id !== wordId);
      const next = { ...prev, [l2Code]: langWords };
      persist(next);
      return next;
    });
    queueRowOp({ type: 'delete', l2: l2Code, wordId, updatedAt: Date.now() });
  }, [persist, queueRowOp]);

  const hasSavedWord = useCallback((l2Code: string, wordId: string): boolean => {
    return (savedWords[l2Code] ?? []).some(w => w.id === wordId);
  }, [savedWords]);

  const getSavedWords = useCallback((l2Code: string): SavedLexicalItemRecord[] => {
    return [...(savedWords[l2Code] ?? [])].sort((a, b) => b.date - a.date);
  }, [savedWords]);

  const clearSavedWords = useCallback((l2Code: string) => {
    liveWordsRef.current = { ...liveWordsRef.current, [l2Code]: [] };
    const current = savedWords[l2Code] ?? [];
    setSavedWords(prev => {
      const next = { ...prev, [l2Code]: [] };
      persist(next);
      return next;
    });
    for (const w of current) {
      queueRowOp({ type: 'delete', l2: l2Code, wordId: w.id, updatedAt: Date.now() });
    }
  }, [persist, queueRowOp, savedWords]);

  /**
   * wordIds with a **pending (unsynced) saved-word PUT** for `l2Code` (or all
   * languages when omitted). The SRS reconciler passes these as
   * `protectedWordIds` so the server never deletes a card for a word that was
   * just saved but hasn't reached the server yet (offline-first mobile). Once
   * the put flushes, the word is no longer protected.
   */
  const getPendingPutWordIds = useCallback((l2Code?: string): string[] => {
    return pendingOpsRef.current
      .filter((op) => op.type === 'put' && (!l2Code || op.l2 === l2Code))
      .map((op) => op.wordId);
  }, []);

  const countOwner = session?.user?.id;
  const collectionCountReady = Boolean(loaded && cloudHydrated && status === 'authenticated' && countOwner &&
    prevUserIdRef.current === countOwner && hydratedUserId.current === countOwner);

  const metadataOwnerScope = loaded && status !== 'loading' && prevUserIdRef.current === (countOwner ?? null)
    ? countOwner ? 'account:' + countOwner : 'anonymous' : null;
  return {
    savedWords,
    loaded,
    cloudHydrated,
    collectionCountReady,
    metadataOwnerScope,
    saveWord,
    rememberEntrySnapshot,
    removeSavedWord,
    hasSavedWord,
    getSavedWords,
    clearSavedWords,
    getPendingPutWordIds,
  };
}

/** Local words absent from the server store (for the one-time anonymous merge). */
export function collectMissingLocalWords(
  server: SavedLexicalItemStore,
  local: SavedLexicalItemStore,
): { l2: string; word: SavedLexicalItemRecord }[] {
  const out: { l2: string; word: SavedLexicalItemRecord }[] = [];
  for (const [l2, words] of Object.entries(local)) {
    const serverIds = new Set((server[l2] ?? []).map(w => w.id));
    for (const w of words) {
      if (w.id && !serverIds.has(w.id)) {
        sanitizeForms(w);
        sanitizeContext(w);
        out.push({ l2, word: w });
      }
    }
  }
  return out;
}

// ── Instance Helpers ──────────────────────────

/** Normalize a record to its instances array, handling legacy single-context records. */
export function normalizeInstances(record: SavedLexicalItemRecord): SavedLexicalItemInstance[] {
  if (record.instances && record.instances.length > 0) {
    return record.instances;
  }
  if (record.context) {
    return [{
      timestamp: record.date,
      form: record.context.form,
      context: record.context,
    }];
  }
  return [];
}

/** Ensure every record has a forms array. Falls back to context.form or '?' for legacy records. */
function sanitizeForms(record: SavedLexicalItemRecord): void {
  if (!Array.isArray(record.forms) || record.forms.length === 0) {
    record.forms = [record.context?.form ?? '?'];
  }
}

/** Ensure a record has at least a minimal valid context. */
function sanitizeContext(record: SavedLexicalItemRecord): void {
  if (!record.context || (!record.context.form && !record.context.text)) {
    const head = record.forms?.[0] ?? '?';
    record.context = { form: head, text: head, textTitle: '' };
  }
}

/** Sanitize an entire store — ensures every record in every L2 has forms + context. */
function sanitizeStore(store: SavedLexicalItemStore): void {
  for (const [l2, words] of Object.entries(store)) {
    store[l2] = words.filter(w => {
      if (!w.id) return false;
      sanitizeForms(w);
      w.entrySnapshot = resolveSavedEntrySnapshot(w.id, l2, w.entrySnapshot);
      sanitizeContext(w);
      if (typeof w.date !== 'number') w.date = Date.now();
      return true;
    });
  }
}

/** Merge two instance arrays, deduping by timestamp+form+text. */
export function mergeInstances(
  a: SavedLexicalItemInstance[],
  b: SavedLexicalItemInstance[],
): SavedLexicalItemInstance[] {
  const seen = new Set<string>();
  const result: SavedLexicalItemInstance[] = [];
  for (const inst of [...a, ...b]) {
    const key = savedOccurrenceIdentity(inst.form,inst.context) ?? `legacy:${inst.timestamp}|${inst.form}|${inst.context.text}`;
    if (!seen.has(key)) {
      seen.add(key);
      result.push(inst);
    }
  }
  return result.sort((x, y) => x.timestamp - y.timestamp);
}

// ── Merge Helpers ──

/** Merge cloud data into local. Merges instances per word, newer date wins per word, cloud-only words are added. */
export function mergeSavedWords(local: SavedLexicalItemStore, cloud: SavedLexicalItemStore): SavedLexicalItemStore {
  const merged: SavedLexicalItemStore = { ...local };

  for (const [l2, cloudWords] of Object.entries(cloud)) {
    const localWords = [...(merged[l2] ?? [])];
    const localById = new Map(localWords.map(w => [w.id, w]));

    for (const cw of cloudWords) {
      const lw = localById.get(cw.id);
      if (!lw) {
        sanitizeForms(cw);
        sanitizeContext(cw);
        if (typeof cw.date !== 'number') cw.date = Date.now();
        localWords.push(cw);
      } else {
        lw.entrySnapshot = resolveSavedEntrySnapshot(lw.id, l2, cw.entrySnapshot) ?? resolveSavedEntrySnapshot(lw.id, l2, lw.entrySnapshot);
        lw.instances = mergeInstances(normalizeInstances(lw), normalizeInstances(cw));
        lw.forms = [...new Set([...(lw.forms ?? []), ...(cw.forms ?? [])])];
        lw.date = Math.max(lw.date, cw.date);
        lw.context = lw.instances[lw.instances.length - 1]!.context;
      }
    }
    merged[l2] = localWords;
  }

  return merged;
}
