'use client';

/**
 * Vocabulary Level Test run state (SPEC-127 Phase 3).
 *
 * Owns the run: fetch a block of items, generate options for the one on screen,
 * prefetch the rest, record answers into the shared estimator, persist after
 * every answer (so a closed tab resumes), and classify once 24 are answered.
 *
 * The estimator is `@langplayer/utils/level-test`; this hook is the only caller
 * and deliberately holds no psychometrics of its own.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDictionary } from '@langplayer/api-client';
import {
  LEVEL_TEST_ITEM_COUNT,
  classifyLevelTest,
  createLevelTestState,
  levelTestSourceDefinition,
  nextLevelTestBand,
  recordLevelTestResponse,
} from '@langplayer/utils';
import type {
  LevelTestBandCount,
  LevelTestItem,
  LevelTestItemsResponse,
  LevelTestResponse,
  LevelTestRunSnapshot,
  StoredLevelTestResult,
} from '@langplayer/shared';
import { log, logwarn } from '@/lib/logger';
import {
  clearLevelTestRun,
  createLevelTestRunId,
  fetchLevelTestItems,
  getLevelTestChoiceManager,
  levelTestDaysUntilRetake,
  loadLevelTestExposure,
  loadLevelTestRun,
  recordLevelTestExposure,
  saveLevelTestResult,
  saveLevelTestRun,
} from '@/lib/level-test';
import { levelTestScale as resolveLevelTestScale } from '@langplayer/shared';

export type LevelTestPhase = 'idle' | 'loading' | 'running' | 'paused' | 'finished' | 'error';

const BLOCK_BANDS = 3;
const ITEMS_PER_BAND = 2;
const PREFETCH_ITEMS = 4;

export interface LevelTestArgs {
  l2: string;
  l1: string;
  l2Name: string;
  l1Name: string;
  startBand?: number;
}

export interface LevelTestController {
  phase: LevelTestPhase;
  item: LevelTestItem | null;
  ladder: LevelTestBandCount[];
  answered: number;
  total: number;
  result: StoredLevelTestResult | null;
  error: string | null;
  cooldownDays: number;
  hasSavedRun: boolean;
  start: () => void;
  resume: () => void;
  answer: (choiceId: string, elapsedMs: number) => void;
  retryItem: () => void;
  skipItem: () => void;
  quit: () => void;
}

function toItem(served: LevelTestItemsResponse['items'][number]): LevelTestItem {
  return {
    id: `${served.numeric}:${served.head}`,
    head: served.head,
    band: served.numeric,
    pos: served.pos,
    pronunciation: served.pronunciation,
    entryId: served.entryId ?? undefined,
    dictId: served.dictId ?? undefined,
    entry: served.entry ?? null,
  };
}

export function useLevelTest(args: LevelTestArgs): LevelTestController {
  const dictionary = useDictionary();
  const dictRef = useRef(dictionary);
  dictRef.current = dictionary;

  const [phase, setPhase] = useState<LevelTestPhase>('idle');
  const [item, setItem] = useState<LevelTestItem | null>(null);
  const [ladder, setLadder] = useState<LevelTestBandCount[]>([]);
  const [answered, setAnswered] = useState(0);
  const [result, setResult] = useState<StoredLevelTestResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cooldownDays, setCooldownDays] = useState(0);
  const [hasSavedRun, setHasSavedRun] = useState(false);

  const runRef = useRef<LevelTestRunSnapshot | null>(null);
  const failuresRef = useRef(0);
  const busyRef = useRef(false);

  const scale = resolveLevelTestScale(args.l2);
  const denominator =
    args.l2.startsWith('zh') || args.l2.startsWith('lzh') ? 'syllabus' : 'frequency';

  // On mount: surface a resumable run and the retake cooldown.
  useEffect(() => {
    setHasSavedRun(Boolean(loadLevelTestRun(args.l2)));
    setCooldownDays(levelTestDaysUntilRetake(args.l2));
  }, [args.l2]);

  const persist = useCallback((next: LevelTestRunSnapshot) => {
    runRef.current = next;
    setLadder(next.ladder);
    setAnswered(next.state.responses.length);
    saveLevelTestRun(next);
  }, []);

  /**
   * Fetch one block of items around `bands`, minus everything this device has
   * already seen (queue, answers, and the 180-day exposure list).
   */
  const fetchBlock = useCallback(
    async (
      run: LevelTestRunSnapshot,
      bands: number[],
    ): Promise<{ items: LevelTestItem[]; response: LevelTestItemsResponse }> => {
      const used = new Set<string>([
        ...run.queue.map((entry) => entry.head),
        ...run.state.responses.map((entry) => entry.head),
        ...loadLevelTestExposure(run.l2).map((entry) => entry.head),
      ]);
      const response = await fetchLevelTestItems({
        l2: run.l2,
        scale: run.scale,
        l1: args.l1,
        bands,
        perBand: ITEMS_PER_BAND,
        exclude: [...used],
        seed: run.id,
        fetchItems: (params) => dictRef.current.levelTestItems(params),
      });
      if (!response.available) throw new Error('level-test unavailable');
      return {
        items: response.items.filter((entry) => !used.has(entry.head)).map(toItem),
        response,
      };
    },
    [args.l1],
  );

  /** Generate the four options for one item. */
  const prepareItem = useCallback(
    async (candidate: LevelTestItem): Promise<LevelTestItem> => {
      const definition = levelTestSourceDefinition(candidate);
      if (!definition) throw new Error('no definition');
      const generated = await getLevelTestChoiceManager().generate({
        head: candidate.head,
        pos: candidate.pos,
        band: candidate.band,
        definition,
        l2Name: args.l2Name,
        l1Name: args.l1Name,
        l1Code: args.l1,
      });
      return {
        ...candidate,
        choices: generated.choices,
        correctChoiceId: generated.correctChoiceId,
        keySource: generated.keySource,
      };
    },
    [args.l1, args.l1Name, args.l2Name],
  );

  const finish = useCallback(
    (run: LevelTestRunSnapshot) => {
      const classification = classifyLevelTest(run.state, run.ladder, denominator);
      const stored: StoredLevelTestResult = {
        engine: 'level-test-2pl-v1',
        l2: run.l2,
        scale: run.scale,
        scaleVersion: run.scaleVersion,
        theta: classification.theta,
        se: classification.se,
        level: classification.level,
        levelLow: classification.levelLow,
        levelHigh: classification.levelHigh,
        size: classification.size,
        bands: classification.bands,
        answered: classification.answered,
        startedAt: run.startedAt,
        completedAt: new Date().toISOString(),
        durationMs: Date.now() - Date.parse(run.startedAt),
        ladder: run.ladder.map((rung) => ({ value: rung.value, numeric: rung.numeric })),
      };
      saveLevelTestResult(run.l2, stored);
      clearLevelTestRun(run.l2);
      runRef.current = null;
      setResult(stored);
      setItem(null);
      setAnswered(classification.answered);
      setCooldownDays(levelTestDaysUntilRetake(run.l2));
      setPhase('finished');
      setHasSavedRun(false);
      log('[LP Web] level-test finished', {
        l2: run.l2,
        level: stored.level,
        range: [stored.levelLow, stored.levelHigh],
        answered: stored.answered,
        size: stored.size
          ? { known: Math.round(stored.size.known), benchmark: stored.size.benchmark }
          : null,
      });
    },
    [denominator],
  );

  /** Keep exactly one item on screen; replenish the queue when it runs low. */
  const advance = useCallback(
    async (run: LevelTestRunSnapshot) => {
      if (busyRef.current) return;
      busyRef.current = true;
      let candidate: LevelTestItem | null = null;
      try {
        setPhase('loading');
        const queue = [...run.queue];
        if (queue.length === 0) {
          const available = run.ladder.map((rung) => rung.numeric);
          const nextBand = nextLevelTestBand(run.state, available);
          const bands = [nextBand, nextBand + 1, nextBand - 1]
            .filter((band) => available.includes(band))
            .slice(0, BLOCK_BANDS);
          const block = await fetchBlock(run, bands);
          queue.push(...block.items);
          if (queue.length === 0) throw new Error('no items');
        }

        candidate = queue.shift() ?? null;
        if (!candidate) throw new Error('no items');
        const ready = await prepareItem(candidate);
        const nextRun: LevelTestRunSnapshot = { ...run, queue };
        persist(nextRun);

        // Prefetch the next few options while the learner reads this one.
        void (async () => {
          for (const entry of queue.slice(0, PREFETCH_ITEMS)) {
            try {
              await prepareItem(entry);
            } catch {
              // A failed prefetch is not an error: it regenerates on demand.
            }
          }
        })();

        failuresRef.current = 0;
        setError(null);
        setItem(ready);
        setPhase('running');
        log('[LP Web] level-test item', {
          head: ready.head,
          band: ready.band,
          answered: nextRun.state.responses.length,
        });
      } catch (cause) {
        failuresRef.current += 1;
        const message = cause instanceof Error ? cause.message : String(cause);
        // Put the word back so Retry regenerates *this* item, not the next one.
        if (candidate && !runRef.current?.queue.some((entry) => entry.id === candidate!.id)) {
          runRef.current = { ...(runRef.current ?? run), queue: [candidate, ...(runRef.current?.queue ?? [])] };
          if (runRef.current) saveLevelTestRun(runRef.current);
        }
        logwarn('[LP Web] level-test item failed', {
          message,
          failures: failuresRef.current,
        });
        setError(message);
        setPhase(failuresRef.current >= 3 ? 'paused' : 'error');
      } finally {
        busyRef.current = false;
      }
    },
    [fetchBlock, persist, prepareItem],
  );

  const start = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      setError(null);
      setResult(null);
      setPhase('loading');
      const startBand = args.startBand ?? 4;
      const run: LevelTestRunSnapshot = {
        id: createLevelTestRunId(),
        l2: args.l2,
        scale,
        state: createLevelTestState(startBand),
        queue: [],
        ladder: [],
        startedAt: new Date().toISOString(),
      };

      const bands = [startBand - 1, startBand, startBand + 1].filter(
        (band) => band >= 1 && band <= 7,
      );
      const first = await fetchBlock(run, bands);
      run.ladder = first.response.bands;
      run.scaleVersion = first.response.scaleVersion;
      run.queue = first.items;
      if (run.queue.length === 0) throw new Error('no items');
      persist(run);
      log('[LP Web] level-test started', {
        l2: args.l2,
        scale,
        startBand,
        ladder: run.ladder.length,
        items: run.queue.length,
      });
      failuresRef.current = 0;
      // advance() owns the guard; hand it over instead of holding it, or the
      // first item would never be prepared (the stuck-on-"generating" bug).
      busyRef.current = false;
      await advance(run);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      logwarn('[LP Web] level-test start failed', { message });
      setError(message);
      setPhase('error');
    } finally {
      busyRef.current = false;
    }
  }, [advance, args.l2, args.startBand, fetchBlock, persist, scale]);

  const resume = useCallback(async () => {
    const saved = loadLevelTestRun(args.l2);
    if (!saved) return;
    runRef.current = saved;
    setLadder(saved.ladder);
    setAnswered(saved.state.responses.length);
    await advance(saved);
  }, [advance, args.l2]);

  const answer = useCallback(
    (choiceId: string, elapsedMs: number) => {
      const run = runRef.current;
      if (!run || !item) return;
      const response: LevelTestResponse = {
        itemId: item.id,
        head: item.head,
        band: item.band,
        correct: item.correctChoiceId === choiceId,
        choiceId,
        elapsedMs,
        answeredAt: new Date().toISOString(),
      };
      const nextRun: LevelTestRunSnapshot = {
        ...run,
        state: recordLevelTestResponse(run.state, response),
      };
      recordLevelTestExposure(run.l2, [item.head]);
      persist(nextRun);
      setItem(null);
      log('[LP Web] level-test answer', {
        head: item.head,
        band: item.band,
        correct: response.correct,
        answered: nextRun.state.responses.length,
      });
      if (nextRun.state.responses.length >= LEVEL_TEST_ITEM_COUNT) {
        finish(nextRun);
        return;
      }
      void advance(nextRun);
    },
    [advance, finish, item, persist],
  );

  const retryItem = useCallback(() => {
    const run = runRef.current;
    if (!run) return;
    setError(null);
    void advance(run);
  }, [advance]);

  const skipItem = useCallback(() => {
    const run = runRef.current;
    if (!run) return;
    // Drop the failed word for good and move on; the run replaces it with the
    // next fetched item, so the 24-item total is preserved.
    const queue = run.queue.filter((entry) => entry.id !== item?.id);
    setError(null);
    setItem(null);
    failuresRef.current = 0;
    void advance({ ...run, queue });
  }, [advance, item]);

  const quit = useCallback(() => {
    clearLevelTestRun(args.l2);
    runRef.current = null;
    setItem(null);
    setAnswered(0);
    setPhase('idle');
    setHasSavedRun(false);
    setError(null);
  }, [args.l2]);

  return useMemo(
    () => ({
      phase,
      item,
      ladder,
      answered,
      total: LEVEL_TEST_ITEM_COUNT,
      result,
      error,
      cooldownDays,
      hasSavedRun,
      start: () => void start(),
      resume: () => void resume(),
      answer,
      retryItem,
      skipItem,
      quit,
    }),
    [
      answered,
      answer,
      cooldownDays,
      error,
      hasSavedRun,
      item,
      ladder,
      phase,
      quit,
      resume,
      result,
      retryItem,
      skipItem,
      start,
    ],
  );
}
