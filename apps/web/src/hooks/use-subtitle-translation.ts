'use client';

import { useEffect, useState, useRef, useCallback } from 'react';
import type { WatchTrack } from '@langplayer/utils';
import type { SubtitleLine } from '@langplayer/shared';
import { PYTHON_API_URL } from '@/lib/api-url';
import { useTranslationOwner } from '@/hooks/use-translation-owner';
import { authenticatedTranslationFetch } from '@/lib/authenticated-fetch';
import { logwarn } from '@/lib/logger';

const PYTHON_URL = PYTHON_API_URL;
const CHUNK_SIZE = 5;
/** Keep legacy video transcript work within the same preview rows as the UI. */
export function boundedVideoSubtitleLines<T>(lines:T[],isPro:boolean):T[]{return isPro?lines:lines.slice(0,10);}
/** How many chunks ahead of and behind the active line to translate. Only lines
 *  in the current and single forward batch of the playhead are ever translated — the rest
 *  stay untranslated until the playhead moves near them. */
const LOOKAHEAD_CHUNKS = 1;

/** Result of a single chunk translation attempt. */
type ChunkResult = 'success' | 'aborted' | 'error';

/**
 * Translates subtitle lines in chunks of 5, only for lines near the
 * playhead (current and one forward chunk). Lines far from the playhead are never
 * translated — they fill in as the user watches.
 *
 * A watcher effect monitors activeIndex changes and restarts the
 * translation loop whenever the playhead moves into a new chunk region
 * that has untranslated chunks. Already-translated chunks are preserved
 * across restarts.
 *
 * If a chunk fails (e.g. server unreachable), the loop stops immediately
 * rather than hammering the server with more failing requests.
 * Call `retry()` to resume translation once the server is back.
 */
export function useSubtitleTranslation(
  l2Lines: SubtitleLine[],
  l1: string,
  l2: string,
  enabled: boolean,
  /** Current active subtitle line index (0-based). Used to prioritize translation. */
  activeIndex?: number,
  /** Optional per-line term to emphasize (parallel to l2Lines). Sent as
   *  `forms` to /translate_array so the server bolds it in the translation. */
  highlightForms?: (string | null | undefined)[],
  watch?: WatchTrack,
  /** Actual viewport rows (subtitle-search); undefined retains playhead policy. */
  visibleLineIndexes?:readonly number[],
): { translatedLines: SubtitleLine[]; loading: boolean; progress: number; error: string | null; retry: () => void } {
  const owner=useTranslationOwner();
  enabled=enabled&&!!owner;
  const nonWatchSignature=watch?null:JSON.stringify([l2Lines,highlightForms]);
  const stableInput=useRef({signature:nonWatchSignature,lines:l2Lines,forms:highlightForms});
  if(watch||stableInput.current.signature!==nonWatchSignature)stableInput.current={signature:nonWatchSignature,lines:l2Lines,forms:highlightForms};
  l2Lines=stableInput.current.lines;highlightForms=stableInput.current.forms;
  const failedRef=useRef(false);
  const [translatedOwner,setTranslatedOwner]=useState(owner);
  const [translatedLines, setTranslatedLines] = useState<SubtitleLine[]>([]);
  // The l2Lines identity the current translatedLines belong to. While the
  // lines have changed (new video) but the reset effect hasn't run yet, the
  // stale translations must not be exposed — returning them for the new line
  // set is what showed the previous video's translation/highlight.
  const [translatedLinesFor, setTranslatedLinesFor] = useState<SubtitleLine[]>(l2Lines);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const resultRef = useRef<SubtitleLine[]>([]);
  const translatedChunksRef = useRef<Set<number>>(new Set());
  const totalChunks = l2Lines.length === 0 ? 0 : Math.ceil(l2Lines.length / CHUNK_SIZE);
  /** Incremented to restart the translation loop from outside (retry). */
  const [retryCounter, setRetryCounter] = useState(0);

  // Keep a ref in sync with activeIndex so the translation loop can
  // re-check priority without restarting on every frame update.
  const activeIndexRef = useRef(activeIndex);
  activeIndexRef.current = activeIndex;
  const visibleIndexesRef=useRef(visibleLineIndexes);visibleIndexesRef.current=visibleLineIndexes;
  const visibleKey=visibleLineIndexes?.join(',');

  // ── Reset state when subtitle lines change (new video) ──
  useEffect(() => {
    resultRef.current = new Array(l2Lines.length);
    translatedChunksRef.current = new Set();
    setTranslatedLinesFor(l2Lines);
    setTranslatedOwner(owner);
    setTranslatedLines([]);
    setProgress(0);

    failedRef.current=false;
    setError(null);
  }, [l2Lines, l1, l2, watch, owner,highlightForms]);

  const translateChunk = useCallback(async (
    chunkIdx: number,
    controller: AbortController,
  ): Promise<ChunkResult> => {
    if (translatedChunksRef.current.has(chunkIdx)) return 'success';

    const start = chunkIdx * CHUNK_SIZE;
    const end = Math.min(start + CHUNK_SIZE, l2Lines.length);
    const chunk = l2Lines.slice(start, end).map((s) => s.line);

    try {
      const res = watch
        ? await watch.batch('translate', start, end - start, controller.signal, l1)
        : await authenticatedTranslationFetch(owner,`${PYTHON_URL}/translate_array`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json','X-LP-Surface':highlightForms?'subtitle-search':'watch' },
            body: JSON.stringify({
              texts: chunk,
              l1,
              l2,
              ...(highlightForms
                ? { forms: chunk.map((_, i) => highlightForms[start + i] ?? null) }
                : {}),
            }),
            signal: controller.signal,
          });

      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      const data = await res.json();
      if (controller.signal.aborted) return 'aborted';
      const translated: string[] = data.translated_texts ?? [];

      // Guard against malformed server responses — don't mark the chunk
      // as done if we got fewer translations than lines in the chunk.
      if (!Array.isArray(translated)||translated.length !== chunk.length||!translated.every(x=>typeof x==='string'&&x.trim())) {
        logwarn(
          `Translation chunk ${chunkIdx}: expected ${chunk.length} results, got ${translated.length}. Retrying next cycle.`,
        );
        return 'error';
      }

      for (let i = 0; i < translated.length; i++) {
        const idx = start + i;
        resultRef.current[idx] = {
          line: translated[i] && translated[i]!==chunk[i] ? translated[i]! : '',
          starttime: l2Lines[idx]!.starttime,
        };
      }

      translatedChunksRef.current.add(chunkIdx);
      const doneCount = translatedChunksRef.current.size * CHUNK_SIZE;
      setTranslatedLinesFor(l2Lines);
      setTranslatedLines([...resultRef.current]);
      setProgress(Math.min(doneCount, l2Lines.length));
      return 'success';
    } catch (err: any) {
      if (err?.name === 'AbortError' || controller.signal.aborted) return 'aborted';
      return 'error';
    }
  }, [l2Lines, l1, l2, highlightForms, watch, owner]);

  // The running loop already follows the playhead. Wake only an idle loop.
  const running = useRef(false);
  useEffect(() => {
    if (!enabled || l2Lines.length === 0||failedRef.current||document.visibilityState==='hidden') {
      setLoading(false);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const run = async () => {
      setLoading(true);
      setError(null);

      // Translate chunks within the lookahead window until all are done.
      // Uses the ref (activeIndexRef) so the loop re-checks priority
      // mid-flight if the user scrolls during translation.
      while (true) {
        if (controller.signal.aborted||document.visibilityState==='hidden') break;

        const next = _pickNextChunk(
          activeIndexRef.current,
          translatedChunksRef.current,
          totalChunks,visibleIndexesRef.current,
        );
        if (next === -1) break; // all lookahead chunks done — stop

        const result = await translateChunk(next, controller);
        if (result === 'error') {
          failedRef.current=true;
          setError('msg.translation_failed');
          break; // stop — don't hammer the server
        }
        if (result === 'aborted') break;
      }

      if (!controller.signal.aborted) {
        setLoading(false);
      }
    };

    running.current = true;
    // React may immediately discard a mount. Do not dispatch its first batch.
    void Promise.resolve().then(() => {
      if (!controller.signal.aborted) return run();
    }).finally(() => {
      if (!controller.signal.aborted) running.current = false;
    });

    return () => {
      controller.abort();
      running.current=false;
    };
  }, [enabled, l2Lines, l1, l2, totalChunks, translateChunk, retryCounter]);

  useEffect(() => {
    if (enabled && totalChunks && !running.current && !failedRef.current &&
        _pickNextChunk(activeIndex, translatedChunksRef.current, totalChunks,visibleIndexesRef.current) !== -1) {
      setRetryCounter(c => c + 1);
    }
  }, [activeIndex, enabled, totalChunks,visibleKey]);

  useEffect(()=>{
    const wake=()=>{if(enabled&&!running.current&&!failedRef.current&&document.visibilityState!=='hidden')setRetryCounter(c=>c+1);};
    document.addEventListener('visibilitychange',wake);
    return()=>document.removeEventListener('visibilitychange',wake);
  },[enabled]);

  const retry = useCallback(() => {
    failedRef.current=false;
    setRetryCounter((c) => c + 1);
  }, []);

  return {
    translatedLines: owner&&translatedOwner===owner&&translatedLinesFor === l2Lines ? translatedLines : [],
    loading:enabled&&loading,
    progress:owner&&translatedOwner===owner?progress:0,
    error:enabled?error:null,
    retry,
  };
}

/**
 * Pick the next chunk to translate within the lookahead window.
 * Only the active and next playback chunks are eligible.
 *
 * Returns -1 when all chunks in the lookahead window are translated.
 */
function _pickNextChunk(
  activeIndex: number | undefined,
  done: Set<number>,
  totalChunks: number,
  visibleLineIndexes?:readonly number[],
): number {
  const prio = activeIndex !== undefined && activeIndex >= 0
    ? Math.floor(activeIndex / CHUNK_SIZE)
    : 0;

  if(visibleLineIndexes!==undefined){
    const eligible=[...new Set(visibleLineIndexes.map(i=>Math.floor(i/CHUNK_SIZE)))].filter(i=>i>=0&&i<totalChunks&&!done.has(i));
    if(eligible.includes(prio))return prio;
    return eligible.sort((a,b)=>Math.abs(a-prio)-Math.abs(b-prio))[0]??-1;
  }
  // Check priority chunk first
  if (prio >= totalChunks) return -1;
  if (!done.has(prio)) return prio;

  // One forward playback batch only. Seeking backwards prioritizes that
  // new active chunk immediately; no additional speculative previous batch.
  const ahead=prio+LOOKAHEAD_CHUNKS;
  if(ahead<totalChunks&&!done.has(ahead))return ahead;

  return -1; // all lookahead chunks translated
}

/**
 * Whether a line index falls inside the translation lookahead window of the
 * active line. Only lines inside this window are ever translated, so skeleton
 * placeholders should match it.
 */
export function isLineInTranslationLookahead(
  lineIndex: number,
  activeIndex: number | undefined,
): boolean {
  const prioChunk = activeIndex !== undefined && activeIndex >= 0
    ? Math.floor(activeIndex / CHUNK_SIZE)
    : 0;
  const chunk=Math.floor(lineIndex/CHUNK_SIZE);
  return chunk>=prioChunk&&chunk<=prioChunk+LOOKAHEAD_CHUNKS;
}
