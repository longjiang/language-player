import { useTranslationDemandActive } from '@/hooks/use-translation-demand-active';
import type { TranslationSurface } from '@/lib/translation-fetch';
import { useLayoutEffect } from 'react';
import { useTranslationAccess } from '@/hooks/use-translation-access';
import { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import type { WatchTrack } from '@langplayer/utils';
import type { SubtitleLine } from '@langplayer/shared';
import { PYTHON_API_URL } from '@/lib/api-url';
import { logerr } from '@/lib/logger';

const CHUNK_SIZE = 5;
/** How many chunks ahead of and behind the active line to translate. Only
 *  lines within ±LOOKAHEAD_CHUNKS of the playhead are ever translated — the
 *  rest stay untranslated until the playhead moves near them (matches web). */
const LOOKAHEAD_CHUNKS = 1;

type ChunkResult = 'success' | 'aborted' | 'error';

/**
 * Translates subtitle lines in chunks of 5, only for lines near the active
 * line (±LOOKAHEAD_CHUNKS). Lines far from the playhead are never translated —
 * they fill in as the user watches/scrolls. Ported from web.
 */
export function useSubtitleTranslation(
  l2Lines: SubtitleLine[],
  l1: string,
  l2: string,
  enabled: boolean,
  /** Current active subtitle line index (0-based) — used to prioritize. */
  activeIndex?: number,
  /** Optional per-line term to emphasize (parallel to l2Lines). */
  highlightForms?: (string | null | undefined)[],
  watch?: WatchTrack,
  surface: TranslationSurface = watch ? 'watch' : 'subtitle-search',
): { translatedLines: SubtitleLine[]; loading: boolean; progress: number; error: string | null; retry: () => void } {
  const { ownerId, fetcher } = useTranslationAccess(surface);
  const active = useTranslationDemandActive();
  enabled = enabled && !!ownerId && active;
  const sourceKey=useMemo(()=>JSON.stringify([l1,l2,l2Lines.map(line=>[line.starttime,line.line]),highlightForms]),[l1,l2,l2Lines,highlightForms]);
  const [translatedLines, setTranslatedLines] = useState<SubtitleLine[]>([]);
  // The l2Lines identity the current translatedLines belong to. While the
  // lines have changed (new video) but the reset effect hasn't run yet, the
  // stale translations must not be exposed — returning them for the new line
  // set is what showed the previous video's translation/highlight.
  const [translatedLinesFor, setTranslatedLinesFor] = useState(sourceKey);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const resultRef = useRef<SubtitleLine[]>([]);
  const translatedChunksRef = useRef<Set<number>>(new Set());
  const deniedRef = useRef(false);
  const totalChunks = l2Lines.length === 0 ? 0 : Math.ceil(l2Lines.length / CHUNK_SIZE);
  /** Incremented to restart the translation loop from outside (retry). */
  const [retryCounter, setRetryCounter] = useState(0);

  const activeIndexRef = useRef(activeIndex);
  activeIndexRef.current = activeIndex;

  // Reset state when subtitle lines or account change.
  useLayoutEffect(() => {
    abortRef.current?.abort();
    resultRef.current = new Array(l2Lines.length);
    translatedChunksRef.current = new Set();
    deniedRef.current = false;
    setTranslatedLinesFor(sourceKey);
    setTranslatedLines([]);
    setProgress(0);

    setError(null);
  }, [sourceKey, watch, ownerId]);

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
        : await fetcher(`${PYTHON_API_URL}/translate_array`, {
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

      if (res.status === 401) { deniedRef.current = true; return 'aborted'; }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      const data = await res.json();
      if (controller.signal.aborted) return 'aborted';
      const translated: string[] = data.translated_texts ?? [];

      // Guard against malformed responses — don't mark the chunk done if we
      // got fewer translations than lines.
      if (translated.length !== chunk.length) {
        logerr(`Translation chunk ${chunkIdx}: expected ${chunk.length}, got ${translated.length}`);
        return 'error';
      }

      for (let i = 0; i < translated.length; i++) {
        const idx = start + i;
        resultRef.current[idx] = {
          line: translated[i] ?? '',
          starttime: l2Lines[idx]!.starttime,
        };
      }

      translatedChunksRef.current.add(chunkIdx);
      const doneCount = translatedChunksRef.current.size * CHUNK_SIZE;
      setTranslatedLinesFor(sourceKey);
      setTranslatedLines([...resultRef.current]);
      setProgress(Math.min(doneCount, l2Lines.length));
      return 'success';
    } catch (err: any) {
      if (err?.name === 'AbortError' || controller.signal.aborted) return 'aborted';
      logerr('Translation chunk failed:', err);
      return 'error';
    }
  }, [sourceKey, watch, fetcher]);

  // The running loop already follows the playhead. Wake only an idle loop.
  const running = useRef(false);
  const activeChunkRef=useRef<number|null>(null);
  useEffect(() => {
    if (!enabled || deniedRef.current || l2Lines.length === 0) {
      setLoading(false);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const run = async () => {
      setLoading(true);
      setError(null);

      while (true) {
        if (controller.signal.aborted) break;
        const next = _pickNextChunk(
          activeIndexRef.current,
          translatedChunksRef.current,
          totalChunks,
        );
        if (next === -1) break;
        activeChunkRef.current=next;
        const result = await translateChunk(next, controller);
        if(!controller.signal.aborted)activeChunkRef.current=null;
        if (result === 'error') {
          setError('msg.translation_failed');
          break;
        }
        if (result === 'aborted') break;
      }

      if (!controller.signal.aborted) {
        setLoading(false);
      }
    };

    activeChunkRef.current=null;
    running.current = true;
    // React may immediately discard a mount. Do not dispatch its first batch.
    void Promise.resolve().then(() => {
      if (!controller.signal.aborted) return run();
    }).finally(() => {
      if (!controller.signal.aborted) running.current = false;
    });
    return () => { controller.abort(); running.current = false; };
  }, [enabled, sourceKey, totalChunks, translateChunk, retryCounter, ownerId]);

  useEffect(() => {
    const desired=typeof activeIndex==='number'&&activeIndex>=0?Math.floor(activeIndex/CHUNK_SIZE):0;
    if(enabled&&running.current&&activeChunkRef.current!==null&&Math.abs(activeChunkRef.current-desired)>LOOKAHEAD_CHUNKS){
      abortRef.current?.abort();running.current=false;setRetryCounter(c=>c+1);return;
    }
    if (enabled && !deniedRef.current && totalChunks && !running.current &&
        _pickNextChunk(activeIndex, translatedChunksRef.current, totalChunks) !== -1) {
      setRetryCounter(c => c + 1);
    }
  }, [activeIndex, enabled, totalChunks]);

  const retry = useCallback(() => {
    deniedRef.current = false;
    setRetryCounter((c) => c + 1);
  }, []);

  return {
    translatedLines: ownerId && translatedLinesFor === sourceKey ? translatedLines : [],
    loading: enabled && loading,
    progress: ownerId ? progress : 0,
    error: ownerId ? error : null,
    retry,
  };
}

/** Pick the next chunk to translate within the lookahead window. */
function _pickNextChunk(
  activeIndex: number | undefined,
  done: Set<number>,
  totalChunks: number,
): number {
  const prio = activeIndex !== undefined && activeIndex >= 0
    ? Math.floor(activeIndex / CHUNK_SIZE)
    : 0;

  if (prio >= totalChunks) return -1;
  if (!done.has(prio)) return prio;

  for (let radius = 1; radius <= LOOKAHEAD_CHUNKS; radius++) {
    const ahead = prio + radius;
    if (ahead < totalChunks && !done.has(ahead)) return ahead;
    const behind = prio - radius;
    if (behind >= 0 && !done.has(behind)) return behind;
  }

  return -1;
}
