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
  LevelTestChoiceRejectedError,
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
  claimDeviceLevelTestRun,
  createLevelTestRunId,
  fetchLevelTestItems,
  getLevelTestChoiceManager,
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
const MAX_REPLACEMENTS = 3;

export interface LevelTestArgs {
  userId?: string;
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
  hasSavedRun: boolean;
  hasDeviceRun: boolean;
  resumeDevice: () => void;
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
  const [hasSavedRun, setHasSavedRun] = useState(false);
  const [hasDeviceRun, setHasDeviceRun] = useState(false);

  const runRef = useRef<LevelTestRunSnapshot | null>(null);
  const failuresRef = useRef(0);
  const busyRef = useRef(false);
  const failedHeadRef = useRef<string | null>(null);

  const scale = resolveLevelTestScale(args.l2);

  // On mount: surface a resumable run.
  useEffect(() => {
    const saved = loadLevelTestRun(args.l2, args.userId);
    setHasSavedRun(Boolean(saved));
    setHasDeviceRun(!!args.userId && !saved && !!loadLevelTestRun(args.l2));
  }, [args.l2, args.userId]);

  const persist = useCallback((next: LevelTestRunSnapshot) => {
    runRef.current = next;
    setLadder(next.ladder);
    setAnswered(next.state.responses.length);
    saveLevelTestRun(next, args.userId);
  }, [args.userId]);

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
        ...(run.rejectedHeads ?? []),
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
      if (!definition) throw new LevelTestChoiceRejectedError('no definition');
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
      const classification = classifyLevelTest(run.state, run.ladder);
      const stored: StoredLevelTestResult = {
        engine: 'level-test-2pl-v1',
        attemptId: run.id,
        l2: run.l2,
        scale: run.scale,
        scaleVersion: run.scaleVersion,
        theta: classification.theta,
        se: classification.se,
        level: classification.level,
        levelLow: classification.levelLow,
        levelHigh: classification.levelHigh,
        bands: classification.bands,
        responses: run.state.responses.map((entry) => ({
          head: entry.head,
          band: entry.band,
          correct: entry.correct,
          chosen: entry.chosen,
          answer: entry.answer ?? '',
        })),
        answered: classification.answered,
        startedAt: run.startedAt,
        completedAt: new Date().toISOString(),
        durationMs: Date.now() - Date.parse(run.startedAt),
        ladder: run.ladder.map((rung) => ({ value: rung.value, numeric: rung.numeric })),
      };
      saveLevelTestResult(run.l2, stored, args.userId);
      clearLevelTestRun(run.l2, args.userId);
      runRef.current = null;
      setResult(stored);
      setItem(null);
      setAnswered(classification.answered);
      setPhase('finished');
      setHasSavedRun(false);
      log('[LP Web] level-test finished', {
        l2: run.l2,
        level: stored.level,
        range: [stored.levelLow, stored.levelHigh],
        answered: stored.answered,
      });
    },
    [args.userId],
  );

  /** Keep exactly one item on screen; replenish the queue when it runs low. */
  const advance = useCallback(
    async (run: LevelTestRunSnapshot) => {
      if (busyRef.current) return;
      busyRef.current = true;
      let working = run;
      let candidate: LevelTestItem | null = null;
      let queue = [...working.queue];
      let replacements = 0;
      try {
        setPhase('loading');
        failedHeadRef.current = null;
        while (true) {
          if (queue.length === 0) {
            const available = working.ladder.map((rung) => rung.numeric);
            const nextBand = nextLevelTestBand(working.state, available);
            const bands = [nextBand, nextBand + 1, nextBand - 1]
              .filter((band) => available.includes(band))
              .slice(0, BLOCK_BANDS);
            const block = await fetchBlock(working, bands);
            queue.push(...block.items);
            if (queue.length === 0) throw new Error('no items');
          }

          candidate = queue.shift() ?? null;
          if (!candidate) throw new Error('no items');
          let ready: LevelTestItem;
          try {
            ready = await prepareItem(candidate);
          } catch (cause) {
            if (!(cause instanceof LevelTestChoiceRejectedError)) throw cause;
            const head = candidate.head;
            working = { ...working, queue: [...queue], rejectedHeads: [...new Set([...(working.rejectedHeads ?? []), head])] };
            persist(working);
            replacements += 1;
            logwarn('[LP Web] level-test replacing rejected item', { head, reason: cause.message, replacements });
            candidate = null;
            if (replacements >= MAX_REPLACEMENTS) throw cause;
            continue;
          }

          const nextRun: LevelTestRunSnapshot = { ...working, queue };
          persist(nextRun);
          // Prefetch choices, but never score an unusable question.
          void (async () => {
            for (const entry of queue.slice(0, PREFETCH_ITEMS)) {
              try { await prepareItem(entry); }
              catch { /* Regenerate or replace if needed when served. */ }
            }
          })();
          failuresRef.current = 0;
          setError(null);
          setItem(ready);
          setPhase('running');
          log('[LP Web] level-test item', {
            head: ready.head, band: ready.band, answered: nextRun.state.responses.length,
          });
          return;
        }
      } catch (cause) {
        failuresRef.current += 1;
        const message = cause instanceof Error ? cause.message : String(cause);
        // A failed transport can be retried against the same item. Retain the
        // entire fetched block, even when it was just retrieved from the server.
        if (candidate) {
          failedHeadRef.current = candidate.head;
          persist({ ...working, queue: [candidate, ...queue] });
        }
        logwarn('[LP Web] level-test item failed', {
          head: candidate?.head, message, failures: failuresRef.current,
        });
        setError(message);
        setPhase(replacements >= MAX_REPLACEMENTS || failuresRef.current >= 3 ? 'paused' : 'error');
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
      runRef.current = null;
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
    const saved = loadLevelTestRun(args.l2, args.userId);
    if (!saved) return;
    runRef.current = saved;
    setLadder(saved.ladder);
    setAnswered(saved.state.responses.length);
    await advance(saved);
  }, [advance, args.l2, args.userId]);

  const resumeDevice = useCallback(async () => {
    if (!args.userId || busyRef.current) return;
    const saved = claimDeviceLevelTestRun(args.l2, args.userId);
    if (!saved) return;
    setHasDeviceRun(false);
    setHasSavedRun(true);
    runRef.current = saved;
    setLadder(saved.ladder);
    setAnswered(saved.state.responses.length);
    await advance(saved);
  }, [advance, args.l2, args.userId]);

  const answer = useCallback(
    (choiceId: string, elapsedMs: number) => {
      const run = runRef.current;
      if (!run || !item) return;
      const correctChoice = item.choices?.find((choice) => choice.id === item.correctChoiceId);
      const chosenChoice = item.choices?.find((choice) => choice.id === choiceId);
      const response: LevelTestResponse = {
        itemId: item.id,
        head: item.head,
        band: item.band,
        correct: item.correctChoiceId === choiceId,
        choiceId,
        chosen: chosenChoice?.text,
        answer: correctChoice?.text,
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
    if (!run) { void start(); return; }
    setError(null);
    void advance(run);
  }, [advance, start]);

  const skipItem = useCallback(() => {
    const run = runRef.current;
    if (!run) { void start(); return; }
    // A validation rejection was already removed. Only skip an actual failed
    // or displayed candidate, never the next valid waiting question.
    const head = failedHeadRef.current ?? item?.head;
    const next = head ? {
      ...run,
      queue: run.queue.filter(entry => entry.head !== head),
      rejectedHeads: [...new Set([...(run.rejectedHeads ?? []), head])],
    } : run;
    setError(null);
    setItem(null);
    failuresRef.current = 0;
    void (async () => { persist(next); await advance(next); })();
  }, [advance, item, persist, start]);

  const quit = useCallback(() => {
    clearLevelTestRun(args.l2, args.userId);
    runRef.current = null;
    setItem(null);
    setAnswered(0);
    setPhase('idle');
    setHasSavedRun(false);
    setError(null);
  }, [args.l2, args.userId]);

  return useMemo(
    () => ({
      phase,
      item,
      ladder,
      answered,
      total: LEVEL_TEST_ITEM_COUNT,
      result,
      error,
      hasSavedRun,
      hasDeviceRun,
      resumeDevice: () => void resumeDevice(),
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
      error,
      hasSavedRun,
      hasDeviceRun,
      resumeDevice,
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
