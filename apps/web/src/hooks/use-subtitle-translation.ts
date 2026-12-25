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
 *  within ±LOOKAHEAD_CHUNKS of the playhead are ever translated — the rest
 *  stay untranslated until the playhead moves near them. */
const LOOKAHEAD_CHUNKS = 3;

/** Result of a single chunk translation attempt. */
type ChunkResult = 'success' | 'aborted' | 'error';

/**
 * Translates subtitle lines in chunks of 5, only for lines near the
 * playhead (±LOOKAHEAD_CHUNKS). Lines far from the playhead are never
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
): { translatedLines: SubtitleLine[]; loading: boolean; progress: number; error: string | null; retry: () => void } {
  const owner=useTranslationOwner();
  enabled=enabled&&!!owner;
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

  // ── Reset state when subtitle lines change (new video) ──
  useEffect(() => {
    resultRef.current = new Array(l2Lines.length);
    translatedChunksRef.current = new Set();
    setTranslatedLinesFor(l2Lines);
    setTranslatedOwner(owner);
    setTranslatedLines([]);
    setProgress(0);

    setError(null);
  }, [l2Lines, l1, l2, watch, owner]);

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
            headers: { 'Content-Type': 'application/json' },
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
      if (translated.length !== chunk.length) {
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
    if (!enabled || l2Lines.length === 0) {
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
        if (controller.signal.aborted) break;

        const next = _pickNextChunk(
          activeIndexRef.current,
          translatedChunksRef.current,
          totalChunks,
        );
        if (next === -1) break; // all lookahead chunks done — stop

        const result = await translateChunk(next, controller);
        if (result === 'error') {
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
    };
  }, [enabled, l2Lines, l1, l2, totalChunks, translateChunk, retryCounter]);

  useEffect(() => {
    if (enabled && totalChunks && !running.current &&
        _pickNextChunk(activeIndex, translatedChunksRef.current, totalChunks) !== -1) {
      setRetryCounter(c => c + 1);
    }
  }, [activeIndex, enabled, totalChunks]);

  const retry = useCallback(() => {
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
 * Only chunks within ±LOOKAHEAD_CHUNKS of the active line are eligible.
 * Chunks expand outward from the priority chunk (ahead first).
 *
 * Returns -1 when all chunks in the lookahead window are translated.
 */
function _pickNextChunk(
  activeIndex: number | undefined,
  done: Set<number>,
  totalChunks: number,
): number {
  const prio = activeIndex !== undefined && activeIndex >= 0
    ? Math.floor(activeIndex / CHUNK_SIZE)
    : 0;

  // Check priority chunk first
  if (prio >= totalChunks) return -1;
  if (!done.has(prio)) return prio;

  // Expand outward from prio (ahead first — user more likely to go forward)
  for (let radius = 1; radius <= LOOKAHEAD_CHUNKS; radius++) {
    const ahead = prio + radius;
    if (ahead < totalChunks && !done.has(ahead)) return ahead;
    const behind = prio - radius;
    if (behind >= 0 && !done.has(behind)) return behind;
  }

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
  return Math.abs(Math.floor(lineIndex / CHUNK_SIZE) - prioChunk) <= LOOKAHEAD_CHUNKS;
}
