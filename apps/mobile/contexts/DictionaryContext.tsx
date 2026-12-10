import React, {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
  useRef,
  type ReactNode,
} from 'react';
import { useLanguage } from '@/contexts/LanguageContext';
import { useDictionary } from '@langplayer/api-client';
import { useT } from '@/hooks/use-t';
import { useAuth } from '@/contexts/AuthContext';
import { useSyncStatus } from '@/contexts/SyncStatusContext';
import type { DictionaryEntry, DictMeta } from '@langplayer/shared';
import { bootLogger } from '@/lib/logger';
import { isOfflineModeError } from '@/lib/offline-mode';
import {
  openDictionaryDB,
  openOfflineDictionaryDB,
  lookupOfflineByL2,
  deleteDictionary as deleteDictDB,
  hasOfflineDictionaryByL2,
  getDownloadedCountByL2,
  getBandMeta,
  saveDictMeta,
  saveBandMeta,
} from '@/lib/dictionary-db';
import {
  downloadAndInstallBandSidecar,
  getRemoteBandVersion,
} from '@/lib/band-sidecar';
import { AppState } from 'react-native';
import {
  downloadPrecompiledDictionary,
} from '@/lib/dictionary-download';
import { downloadLemmaTable, deleteLemmaTable } from '@/lib/tokenizer-db';

const { log, logwarn } = bootLogger;
import { LEMMA_TABLE_CAP_LIMIT, LEMMA_TABLE_CAPPED_LANGS, TOKENIZER_CONFIG } from '@langplayer/shared';
import { PYTHON_API_URL } from '@/lib/api-url';
import type { SQLiteDatabase } from 'expo-sqlite';
import {
  RECENT_STORAGE_PREFIX,
  recentStorageGet,
  recentStorageSet,
  recentStorageRemove,
  clearRecentSearchesStorage,
} from '@/lib/recent-searches-storage';

// ── Sidebar / wordlist types ────────────────

export type SidebarSource =
  | { kind: 'saved' }
  | { kind: 'results'; items: DictionaryEntry[] }
  | {
      kind: 'wordlist';
      items: { head: string; dictionaryId: string; entryId: string; id: string; pronunciation?: string; definition?: string }[];
      currentId: string;
      /** Origin of the wordlist — used for the sidebar title ('corpus' → "Related", 'wordlist' → "Word List"). */
      source?: 'search' | 'saved' | 'corpus' | 'wordlist';
    };

// ── Download state ──────────────────────────

export interface DownloadState {
  status: 'idle' | 'downloading' | 'completed' | 'failed';
  progress: number; // 0–100
  downloaded: number;
  total: number;
  phase?: 'dictionary' | 'insert' | 'bands' | 'lemma' | 'tokenizer' | 'finalizing';
  error?: string;
}

// ── Context shape ───────────────────────────

interface DictionaryContextValue {
  query: string;
  setQuery: (v: string) => void;
  results: DictionaryEntry[] | null;
  loading: boolean;
  error: string | null;
  message: string | null;
  searchedText: string;

  doSearch: (term: string) => Promise<void>;
  clearSearch: () => void;

  recentSearches: string[];
  clearRecent: () => void;
  /** Record a term as a recent search without performing a new lookup. */
  saveRecentTerm: (term: string) => Promise<void>;

  cameFromSearch: boolean;
  setCameFromSearch: (v: boolean) => void;

  sidebarSource: SidebarSource;
  setSidebarSource: (s: SidebarSource) => void;
  detailHead: string | null;
  setDetailHead: (v: string | null) => void;

  /** Offline / download */
  startDownload: (l2: string) => Promise<void>;
  cancelDownload: (l2: string) => void;
  deleteDictionary: (l2: string) => Promise<void>;
  getDownloadState: (l2: string) => DownloadState;
  isOfflineAvailable: (l2: string) => Promise<boolean>;
  getDownloadedCount: (l2: string) => Promise<number>;
  /** Bumps whenever a download state changes (for availability re-checks). */
  downloadStatesVersion: number;
  /** Refresh just the band sidecar (SPEC-137) and record its version. */
  updateBandData: (l2: string) => Promise<boolean>;
}

const DictionaryContext = createContext<DictionaryContextValue | null>(null);


// ── Session memory cache ────────────────────
// Caches online lookup results in memory to avoid redundant network
// calls within a session. Cleared when L2 changes.
const sessionCache = new Map<string, DictionaryEntry[]>();

/** Dictionary search shows real dictionary entries only — LLM-only results
 *  (e.g. nonsense words) should surface as "no results" instead. */
function stripLlmEntries(entries: DictionaryEntry[]): DictionaryEntry[] {
  return entries.filter(
    (e) => (e as any).kind !== 'llm' && (e as any).match_type !== 'llm',
  );
}

// ── Provider ────────────────────────────────

const MAX_RECENT = 10;

async function loadRecent(l2Code: string): Promise<string[]> {
  try {
    const raw = await recentStorageGet(`${RECENT_STORAGE_PREFIX}${l2Code}`);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch { return []; }
}

async function saveRecent(l2Code: string, term: string) {
  try {
    const prev = await loadRecent(l2Code);
    const filtered = prev.filter((t) => t !== term);
    filtered.unshift(term);
    const items = filtered.slice(0, MAX_RECENT);
    log('[Dict] saveRecent — l2:', l2Code, 'term:', term, 'items:', items.length);
    await recentStorageSet(`${RECENT_STORAGE_PREFIX}${l2Code}`, JSON.stringify(items));
  } catch (e) { log('[Dict] saveRecent failed:', e); }
}

export function DictionaryProvider({ children }: { children: ReactNode }) {
  const t = useT();
  const tRef = useRef(t);
  tRef.current = t;
  const { l1Lang, l2Lang } = useLanguage();
  const { user } = useAuth();
  const { status } = useSyncStatus();
  const dict = useDictionary();
  const l2Code = l2Lang.code;

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<DictionaryEntry[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchedText, setSearchedText] = useState('');

  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [cameFromSearch, setCameFromSearch] = useState(false);
  const [sidebarSource, setSidebarSource] = useState<SidebarSource>({ kind: 'saved' });
  const [detailHead, setDetailHead] = useState<string | null>(null);
  const prevUserIdRef = useRef<string | null | undefined>(undefined);

  // ── Offline / download state ──
  const dbRef = useRef<SQLiteDatabase | null>(null);
  const downloadStatesRef = useRef<Map<string, DownloadState>>(new Map());
  const [downloadStatesVersion, setDownloadStatesVersion] = useState(0); // bump to trigger re-renders
  const cancelRef = useRef<Map<string, boolean>>(new Map());
  const downloadAbortRef = useRef<Map<string, AbortController>>(new Map());
  // Local availability state for the doSearch gate (can't use the
  // useOfflineDictionaryAvailable hook here — it reads this provider's own
  // context).
  const [dictAvailable, setDictAvailable] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    setDictAvailable(null);
    void hasOfflineDictionaryByL2(l2Code)
      .then((value) => {
        if (!cancelled) setDictAvailable(value);
        // Warm the per-language SQLite handle in the background so the first
        // popup tap doesn't pay the open + one-time migration cost.
        if (value) {
          void openOfflineDictionaryDB(l2Code).catch(() => {});
        }
      })
      .catch((err) => {
        // Settle the gate (never leave it at null) — an unopenable central DB
        // means the offline dictionary is not usable right now.
        logwarn(`offline dictionary availability check failed for ${l2Code}: ${(err as Error)?.message ?? err}`);
        if (!cancelled) setDictAvailable(false);
      });
    return () => {
      cancelled = true;
    };
  }, [l2Code, downloadStatesVersion]);

  // Init DB on mount. A failure is logged and retried by the next open (the
  // memoized rejection is cleared in openDictionaryDB), so it must not become an
  // unhandled rejection here.
  useEffect(() => {
    openDictionaryDB()
      .then((db) => { dbRef.current = db; })
      .catch((err) => {
        logwarn(`dictionary DB warm-up failed: ${(err as Error)?.message ?? err}`);
      });
  }, []);

  // Load recent on mount and when L2 changes; clear session cache
  useEffect(() => {
    loadRecent(l2Code).then((terms) => {
      log('[Dict] recents loaded', { l2: l2Code, count: terms.length });
      setRecentSearches(terms);
    });
    // Reset state on language change
    setQuery('');
    setResults(null);
    setMessage(null);
    setError(null);
    setSearchedText('');
    setCameFromSearch(false);
    // Clear session memory cache on L2 switch
    sessionCache.clear();
  }, [l2Code]);

  // ── User change (logout/login): clear user-scoped search state ──
  useEffect(() => {
    const prevId = prevUserIdRef.current;
    const nextId = user?.id ?? null;
    prevUserIdRef.current = nextId;
    // Skip transitions from a missing previous user (undefined or null): on
    // launch `user` hydrates from null to the logged-in account, and that is
    // not a user change. Wiping here is why recent searches never survived an
    // app restart. Only a real previous user id (logout, or switching
    // accounts) triggers the wipe.
    if (!prevId) {
      log('[Dict] user change — skip (no previous user)', { nextId });
      return;
    }
    if (prevId === nextId) {
      log('[Dict] user change — no-op', { nextId });
      return;
    }

    log('[Dict] user change — WIPING recents', { prevId, nextId });
    sessionCache.clear();
    setRecentSearches([]);
    setQuery('');
    setResults(null);
    setMessage(null);
    setError(null);
    setSearchedText('');
    setCameFromSearch(false);
    void clearRecentSearchesStorage();
  }, [user?.id]);

  // ── 4-tier lookup ──────────────────────────

  const doSearch = useCallback(async (term: string) => {
    const trimmed = term.trim();
    if (!trimmed) return;

    // Offline without a downloaded dictionary: lookups can't work — show a
    // clear message instead of the network-blocked error.
    if (status.effectiveOffline && dictAvailable === false) {
      setQuery(trimmed);
      setSearchedText(trimmed);
      setMessage(tRef.current('msg.offline_dictionary_required'));
      setResults(null);
      setError(null);
      setLoading(false);
      return;
    }

    setQuery(trimmed);
    setLoading(true);
    setError(null);
    setMessage(null);
    setSearchedText(trimmed);

    const cacheKey = `${l2Code}:${trimmed}`;

    try {
      // ── Tier 1: Memory cache ──
      log('[Dict] tier 1 memory lookup — l2:', l2Code, 'text:', trimmed);
      const cached = stripLlmEntries(sessionCache.get(cacheKey) ?? []);
      if (cached && cached.length > 0) {
        log('[Dict] memory cache hit —', trimmed);
        setResults(cached);
        setMessage(cached.length === 0 ? tRef.current('msg.no_results') : null);
        setLoading(false);
        await saveRecent(l2Code, trimmed);
        setRecentSearches(await loadRecent(l2Code));
        return;
      }

      // ── Tier 2: Offline SQLite (precompiled file first, legacy table fallback) ──
      log('[Dict] tier 2 offline lookup — l2:', l2Code, 'text:', trimmed);
      const offline = await lookupOfflineByL2(l2Code, trimmed, true);
      if (offline && offline.length > 0) {
        log('[Dict] offline hit —', trimmed, `(${offline.length} entries)`);
        sessionCache.set(cacheKey, offline);
        setResults(offline);
        setLoading(false);
        await saveRecent(l2Code, trimmed);
        setRecentSearches(await loadRecent(l2Code));
        return;
      }
      log('[Dict] tier 2 offline miss — l2:', l2Code, 'text:', trimmed, '— falling back to online');

      // ── Tier 4: Online lookup ──
      log('[Dict] tier 4 online lookup — l2:', l2Code, 'text:', trimmed, 'l1:', l1Lang.code);
      const res = await dict.lookup(trimmed, l2Code, l1Lang.code, true);
      const entries = stripLlmEntries(res.results ?? []);
      log('[Dict] online lookup —', trimmed, `(${entries.length} entries)`);

      // Cache in memory
      if (entries.length > 0) {
        sessionCache.set(cacheKey, entries);
      }

      setResults(entries);
      setMessage(entries.length === 0 ? tRef.current('msg.no_results') : (res.message ?? null));
      await saveRecent(l2Code, trimmed);
      setRecentSearches(await loadRecent(l2Code));
    } catch (e: any) {
      logwarn('[Dict] ❌ dictionary lookup failed — l2:', l2Code, 'text:', trimmed, 'error:', e?.message ?? e);
      setError(
        isOfflineModeError(e)
          ? tRef.current('error.offline_mode_blocked')
          : (e?.message ?? tRef.current('error.general')),
      );
      setResults(null);
    } finally {
      setLoading(false);
    }
  }, [dict, l2Code, l1Lang.code, status.effectiveOffline, dictAvailable]);

  const clearSearch = useCallback(() => {
    setQuery('');
    setResults(null);
    setMessage(null);
    setError(null);
    setSearchedText('');
    setCameFromSearch(false);
  }, []);

  const clearRecent = useCallback(async () => {
    try {
      await recentStorageRemove(`${RECENT_STORAGE_PREFIX}${l2Code}`);
      setRecentSearches([]);
    } catch { /* ignore */ }
  }, [l2Code]);

  const saveRecentTerm = useCallback(async (term: string) => {
    const trimmed = term.trim();
    if (!trimmed) return;
    log('[Dict] saveRecentTerm', { l2: l2Code, term: trimmed });
    await saveRecent(l2Code, trimmed);
    const updated = await loadRecent(l2Code);
    log('[Dict] saveRecentTerm done', { l2: l2Code, count: updated.length, terms: updated });
    setRecentSearches(updated);
  }, [l2Code]);

  // ── Download management ────────────────────

  const getDownloadState = useCallback((l2: string): DownloadState => {
    return downloadStatesRef.current.get(l2) ?? { status: 'idle', progress: 0, downloaded: 0, total: 0 };
  }, []);

  const isOfflineAvailable = useCallback(async (l2: string): Promise<boolean> => {
    return hasOfflineDictionaryByL2(l2);
  }, []);

  // ── SPEC-137: band sidecar refresh ──
  // The sidecar is small (sub-2 MB) and versioned independently of the
  // dictionary payload, so it can refresh on its own: no full re-download.
  const updateBandData = useCallback(async (l2: string): Promise<boolean> => {
    try {
      const meta = await downloadAndInstallBandSidecar(l2);
      const db = await openDictionaryDB();
      await saveBandMeta(db, {
        ...meta,
        downloaded_at: new Date().toISOString(),
      });
      // Cached entries carry the previous overlay; drop them so the next read
      // shows the new band.
      sessionCache.clear();
      log('[DictContext] ✅ band data updated — l2:', l2, 'version:', meta.version, 'hasBands:', meta.hasBands);
      return true;
    } catch (e: any) {
      logwarn('[DictContext] ⚠️ band data update failed — l2:', l2, e?.message ?? e);
      return false;
    }
  }, []);

  // Guard the opportunistic HEAD check: the effect dependencies can change
  // often, and a 60 s per-language window is plenty for a sub-2 MB refresh.
  const bandRefreshRef = useRef<{ l2: string; at: number } | null>(null);
  const bandRefreshInFlight = useRef(false);

  /** Refresh the sidecar when the server advertises a newer version. */
  const refreshBandSidecarIfStale = useCallback(async (l2: string): Promise<void> => {
    try {
      if (status.effectiveOffline) return;
      if (bandRefreshInFlight.current) return;
      const last = bandRefreshRef.current;
      if (last && last.l2 === l2 && Date.now() - last.at < 60_000) return;
      bandRefreshRef.current = { l2, at: Date.now() };
      if (!(await hasOfflineDictionaryByL2(l2))) return;
      bandRefreshInFlight.current = true;
      const remoteVersion = await getRemoteBandVersion(l2);
      if (!remoteVersion) return;
      const db = await openDictionaryDB();
      const stored = await getBandMeta(db, l2);
      if (stored?.version === remoteVersion) return;
      log('[DictContext] band sidecar stale — l2:', l2, 'stored:', stored?.version ?? '(none)', 'remote:', remoteVersion);
      await updateBandData(l2);
    } catch (e: any) {
      logwarn('[DictContext] band sidecar refresh skipped — l2:', l2, e?.message ?? e);
    } finally {
      bandRefreshInFlight.current = false;
    }
  }, [status.effectiveOffline, updateBandData]);

  // Auto-refresh on L2 activation and when the app returns to the foreground
  // (SPEC-137 P3). HEAD check only; the body is fetched only when stale.
  useEffect(() => {
    void refreshBandSidecarIfStale(l2Code);
  }, [l2Code, refreshBandSidecarIfStale]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshBandSidecarIfStale(l2Code);
    });
    return () => subscription.remove();
  }, [l2Code, refreshBandSidecarIfStale]);

  const getDownloadedCount = useCallback(async (l2: string): Promise<number> => {
    return getDownloadedCountByL2(l2);
  }, []);

  const startDownload = useCallback(async (l2: string) => {
    log('[DictContext] 📥 startDownload — l2:', l2, '— timestamp:', Date.now());

    if (!dbRef.current) {
      log('[DictContext] DB not open, opening...');
      try { dbRef.current = await openDictionaryDB(); } catch (e) {
        log('[DictContext] ❌ Failed to open DB:', e);
        return;
      }
    }

    const db = dbRef.current;
    const stateMap = downloadStatesRef.current;
    const cancelMap = cancelRef.current;
    const controller = new AbortController();
    downloadAbortRef.current.set(l2, controller);

    // Reset cancel flag
    cancelMap.set(l2, false);

    // Set initial state
    stateMap.set(l2, {
      status: 'downloading',
      progress: 1,
      downloaded: 0,
      total: 0,
      phase: 'dictionary',
    });
    setDownloadStatesVersion((v) => v + 1);

    const update = (patch: Partial<DownloadState>) => {
      const current = stateMap.get(l2) ?? {
        status: 'downloading' as const,
        progress: 0,
        downloaded: 0,
        total: 0,
      };
      stateMap.set(l2, { ...current, ...patch });
      setDownloadStatesVersion((v) => v + 1);
    };
    const startTime = Date.now();
    let lastNetworkPct = -1;
    let installed = false;

    try {
      log('[DictContext] 📦 downloading precompiled /dictionary/download — l2:', l2, 'l1:', l1Lang.code);
      const fileMeta = await downloadPrecompiledDictionary(
        l2,
        l1Lang.code,
        (fraction) => {
          // Network transfer maps to 0–90% of the bar; finalize at 90–100%.
          const pct = Math.min(90, Math.floor(fraction * 90));
          if (pct !== lastNetworkPct) {
            lastNetworkPct = pct;
            update({
              status: 'downloading',
              phase: 'dictionary',
              progress: Math.max(1, pct),
              downloaded: 0,
              total: 0,
            });
          }
        },
        controller.signal,
      );
      installed = true;

      const total = fileMeta.entry_count ?? 0;
      const version = fileMeta.version ?? '';
      log('[DictContext] ✅ precompiled dictionary downloaded — l2:', l2, 'total:', total, 'version:', version.slice(0, 12), '— took', Date.now() - startTime, 'ms');

      if (cancelMap.get(l2)) {
        log('[DictContext] 🛑 Cancelled after download, cleaning up — l2:', l2);
        await deleteDictDB(db, l2);
        stateMap.set(l2, { status: 'idle', progress: 0, downloaded: 0, total: 0 });
        setDownloadStatesVersion((v) => v + 1);
        throw new Error('Download cancelled');
      }

      // A fresh dictionary file is on disk now — drop every in-memory copy
      // (main-thread headword/pronunciation maps, WebView dict worker, cached
      // lemmatizations) so the next read uses the new data.
      try {
        const { clearDictionaryCaches } = await import('@/lib/tokenizer');
        clearDictionaryCaches(l2);
        log('[DictContext] 🧹 cleared in-memory tokenizer/dict caches — l2:', l2);
      } catch {}

      // Save metadata in the central DB so the offline dictionaries list and
      // storage accounting work without opening every per-language file.
      const meta: DictMeta = {
        l2,
        downloaded_at: new Date().toISOString(),
        entry_count: total,
        size_bytes: fileMeta.size_bytes ?? 0,
        version,
      };
      await saveDictMeta(db, meta);
      log('[DictContext] 💾 dict_meta saved — l2:', l2, 'meta:', JSON.stringify(meta).slice(0, 120));
      update({
        status: 'downloading',
        phase: 'finalizing',
        progress: 90,
        downloaded: total,
        total,
      });

      // ── SPEC-137: Download the band sidecar ──
      // The dictionary payload's levels are a snapshot from export time. The
      // sidecar carries the current bands (badges + offline Word List) and is
      // tiny, so it is refreshed independently of the 17–46 MB dictionary.
      // Non-fatal: without it the dictionary still works, badges fall back to
      // the snapshot, and the offline-dictionaries screen offers an update.
      if (cancelMap.get(l2)) throw new Error('Download cancelled');
      try {
        update({
          status: 'downloading',
          phase: 'bands',
          progress: 91,
          downloaded: total,
          total,
        });
        const bandMeta = await downloadAndInstallBandSidecar(l2, controller.signal);
        await saveBandMeta(db, {
          ...bandMeta,
          downloaded_at: new Date().toISOString(),
        });
        log('[DictContext] ✅ band sidecar installed — l2:', l2, 'version:', bandMeta.version, 'hasBands:', bandMeta.hasBands);
      } catch (e: any) {
        if (cancelMap.get(l2)) throw new Error('Download cancelled');
        logwarn('[DictContext] ⚠️ band sidecar download failed (non-fatal) — l2:', l2, e?.message ?? e);
      }

      // ── SPEC-018 Phase 2a: Download lemma table as sidecar ──
      const tokenConfig = TOKENIZER_CONFIG[l2];
      if (tokenConfig?.hasLemmaTable) {
        if (cancelMap.get(l2)) throw new Error('Download cancelled');
        update({
          status: 'downloading',
          phase: 'lemma',
          progress: 92,
          downloaded: total,
          total,
        });
        log('[DictContext] 📥 downloading lemma table — l2:', l2, 'size:', tokenConfig.lemmaTableSize);
        const lemmaStart = Date.now();
        let lastLemmaPct = -1;
        try {
          const ok = await downloadLemmaTable(
            l2,
            PYTHON_API_URL,
            LEMMA_TABLE_CAPPED_LANGS.has(l2) ? LEMMA_TABLE_CAP_LIMIT : undefined,
            controller.signal,
            (p) => {
              if (p.phase === 'fetch') {
                update({ status: 'downloading', phase: 'lemma', progress: 92, downloaded: total, total });
              } else if (p.phase === 'parse') {
                log('[DictContext] lemma table payload — l2:', l2, 'bytes:', p.bytes ?? 0);
                update({ status: 'downloading', phase: 'lemma', progress: 93, downloaded: total, total });
              } else if (p.phase === 'insert' && p.total) {
                const processed = p.processed ?? 0;
                const pct = 92 + Math.min(6, Math.round((processed / p.total) * 6));
                if (pct === lastLemmaPct) return;
                lastLemmaPct = pct;
                update({
                  status: 'downloading',
                  phase: 'insert',
                  progress: pct,
                  downloaded: processed,
                  total: p.total,
                });
              }
            },
          );
          log('[DictContext] ' + (ok ? '✅' : '⚠️') + ' lemma table — l2:', l2, ok ? 'downloaded' : 'unavailable', 'took:', Date.now() - lemmaStart, 'ms');
        } catch (e: any) {
          if (cancelMap.get(l2)) throw new Error('Download cancelled');
          log('[DictContext] ⚠️ lemma table download failed (non-fatal) — l2:', l2, e?.message ?? e);
        }
      }

      // ── SPEC-018 Phase 2c/2d: Download kuromoji/kuromoji-ko data pack ──
      // Japanese (ja): kuromoji + IPADIC dict, Korean (ko): kuromoji-ko + mecab-ko-dic
      if (tokenConfig?.needsKuromoji) {
        if (cancelMap.get(l2)) throw new Error('Download cancelled');
        update({
          status: 'downloading',
          phase: 'tokenizer',
          progress: 94,
          downloaded: total,
          total,
        });
        log('[DictContext] 📥 downloading kuromoji data pack — l2:', l2, 'size:', tokenConfig.tokenizerDataSize);
        try {
          const { downloadKuromojiData } = await import('@/lib/tokenizer-db');
          const ok = await downloadKuromojiData(
            l2,
            PYTHON_API_URL,
            (fraction) => {
              // Tokenizer pack maps to 94–99% of the bar.
              const pct = Math.min(99, 94 + Math.round(fraction * 5));
              update({
                status: 'downloading',
                phase: 'tokenizer',
                progress: pct,
                downloaded: total,
                total,
              });
            },
            controller.signal,
          );
          log('[DictContext] ' + (ok ? '✅' : '⚠️') + ' kuromoji data — l2:', l2, ok ? 'downloaded' : 'unavailable');
          if (ok) {
            // Reset the tokenizer singleton so next lemmatizeText() reloads
            const { resetTokenizer } = await import('@/lib/tokenizer');
            resetTokenizer(l2);
          }
          if (cancelMap.get(l2)) throw new Error('Download cancelled');
        } catch (e: any) {
          if (cancelMap.get(l2)) throw new Error('Download cancelled');
          log('[DictContext] ⚠️ kuromoji data download failed (non-fatal) — l2:', l2, e?.message ?? e);
        }
      }

      stateMap.set(l2, {
        status: 'completed',
        progress: 100,
        downloaded: total,
        total,
        phase: 'finalizing',
      });
      setDownloadStatesVersion((v) => v + 1);
      log('[DictContext] 🎉 download complete — l2:', l2, 'total entries:', total);

    } catch (e: any) {
      log('[DictContext] ❌ download failed — l2:', l2, 'error:', e?.message ?? e);
      // If the new file was installed and something later failed (metadata
      // write, lemma pack, etc.), remove it so we don't leave a half-flagged
      // dictionary. A failure before install leaves the old file untouched.
      if (installed) {
        try { await deleteDictDB(db, l2); } catch {}
      }

      if (cancelMap.get(l2)) {
        stateMap.set(l2, { status: 'idle', progress: 0, downloaded: 0, total: 0 });
        setDownloadStatesVersion((v) => v + 1);
        throw new Error('Download cancelled');
      }

      stateMap.set(l2, {
        status: 'failed',
        progress: 0,
        downloaded: 0,
        total: 0,
        error: isOfflineModeError(e)
          ? tRef.current('error.offline_mode_blocked')
          : (e?.message ?? tRef.current('msg.download_failed')),
      });
      setDownloadStatesVersion((v) => v + 1);
    } finally {
      downloadAbortRef.current.delete(l2);
    }
  }, [l1Lang.code]);

  const cancelDownload = useCallback((l2: string) => {
    cancelRef.current.set(l2, true);
    downloadAbortRef.current.get(l2)?.abort();
  }, []);

  const deleteDictionary = useCallback(async (l2: string) => {
    if (!dbRef.current) {
      try { dbRef.current = await openDictionaryDB(); } catch { return; }
    }
    downloadAbortRef.current.get(l2)?.abort();
    cancelRef.current.set(l2, true);
    // Also clean up lemma table (SPEC-018 Phase 2a)
    try { await deleteLemmaTable(l2); } catch {}
    // Also clean up kuromoji/kuromoji-ko data pack (SPEC-018 Phase 2c/2d)
    if (TOKENIZER_CONFIG[l2]?.needsKuromoji) {
      try {
        const { deleteKuromojiData } = await import('@/lib/tokenizer-db');
        await deleteKuromojiData(l2);
      } catch {}
    }
    // Drop the dictionary table + metadata last so the VACUUM reclaims every
    // freed page from the dict, lemma, and tokenizer cleanup in one pass.
    await deleteDictDB(dbRef.current, l2);
    // Drop in-memory headword/tokenizer/lemmatization state for this language.
    try {
      const { clearDictionaryCaches } = await import('@/lib/tokenizer');
      clearDictionaryCaches(l2);
    } catch {}
    downloadStatesRef.current.delete(l2);
    setDownloadStatesVersion((v) => v + 1);
  }, []);

  return (
    <DictionaryContext.Provider
      value={{
        query, setQuery, results, loading, error, message, searchedText,
        doSearch, clearSearch,
        recentSearches, clearRecent, saveRecentTerm,
        cameFromSearch, setCameFromSearch,
        sidebarSource, setSidebarSource, detailHead, setDetailHead,
        startDownload, cancelDownload, deleteDictionary,
        getDownloadState, isOfflineAvailable, getDownloadedCount,
        downloadStatesVersion, updateBandData,
      }}
    >
      {children}
    </DictionaryContext.Provider>
  );
}

export function useDictionaryContext() {
  const ctx = useContext(DictionaryContext);
  if (!ctx) throw new Error('useDictionaryContext must be used within <DictionaryProvider>');
  return ctx;
}
