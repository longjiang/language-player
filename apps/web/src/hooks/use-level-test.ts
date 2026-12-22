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
  eligibleLevelTestBands,
  levelTestPrefetchCandidate,
  levelTestCognateKey,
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
  screenLevelTestCandidates,
  loadLevelTestExposure,
  loadLevelTestRun,
  recordLevelTestExposure,
  saveLevelTestResult,
  saveLevelTestRun,
} from '@/lib/level-test';
import { levelTestScale as resolveLevelTestScale } from '@langplayer/shared';

export type LevelTestPhase = 'idle' | 'loading' | 'running' | 'paused' | 'finished' | 'error';

const ITEMS_PER_BAND = 5;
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
        ...(run.currentItem ? [run.currentItem.head] : []),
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

  const screenCandidates = useCallback(async (items: LevelTestItem[]) => {
    const pair = { l1: args.l1, l2: args.l2, l1Name: args.l1Name, l2Name: args.l2Name };
    // Verified pool snapshots carry a versioned pair/source marker; old
    // snapshots are screened lazily without touching answered/current cards.
    if (items.every(item => item.cognateScreenKey === levelTestCognateKey(pair, item))) {
      return { items, rejectedHeads: [] as string[] };
    }
    return screenLevelTestCandidates(pair, items);
  }, [args.l1, args.l2, args.l1Name, args.l2Name]);

  /** Generate the four options for one item. */
  const prepareItem = useCallback(
    async (candidate: LevelTestItem): Promise<LevelTestItem> => {
      if (candidate.choices?.length && candidate.correctChoiceId) return candidate;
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
      let candidate: LevelTestItem | null = working.currentItem ?? null;
      const exhausted = new Set(working.exhaustedBands ?? []);
      let queue = [...working.queue];
      let replacements = 0;
      const screenedEmptyAttempts = new Map<number, number>();
      let emptyScreenRefills = 0;
      try {
        setPhase('loading');
        failedHeadRef.current = null;
        // Screen unshown legacy/initial candidates in one batch. A ready
        // current question was already shown and remains immutable.
        const alreadyShown = candidate?.choices?.length && candidate.correctChoiceId;
        if (!alreadyShown) {
          const unshownCurrent = candidate;
          const screening = await screenCandidates(unshownCurrent ? [unshownCurrent, ...queue] : queue);
          if (screening.rejectedHeads.length) log('[LP Web] level-test cognates screened', { rejected: screening.rejectedHeads.length, accepted: screening.items.length });
          queue = screening.items.filter(entry => entry.id !== unshownCurrent?.id);
          if (unshownCurrent) candidate = screening.items.find(entry => entry.id === unshownCurrent.id) ?? null;
          working = { ...working, queue: [...queue], currentItem: candidate ?? undefined,
            rejectedHeads: [...new Set([...(working.rejectedHeads ?? []), ...screening.rejectedHeads])] };
          persist(working);
        }
        while (true) {
          if (!candidate) {
            const available = eligibleLevelTestBands(working.state, working.ladder.map(rung => rung.numeric))
              .filter(band => !exhausted.has(band) && (emptyScreenRefills < 4 || queue.some(entry => entry.band === band)));
            if (!available.length) throw new Error('no eligible items remain');
            const nextBand = nextLevelTestBand(working.state, available);
            let index = queue.findIndex(entry => entry.band === nextBand);
            if (index < 0) {
              const block = await fetchBlock({ ...working, queue }, [nextBand]);
              const screened = await screenCandidates(block.items);
              queue.push(...screened.items);
              working = { ...working, rejectedHeads: [...new Set([...(working.rejectedHeads ?? []), ...screened.rejectedHeads])] };
              // Keep candidates already fetched even if the desired band has
              // no eligible stock; don't hammer the same empty band this advance.
              working = { ...working, queue: [...queue] };
              index = queue.findIndex(entry => entry.band === nextBand);
              if (index < 0) {
                if (block.items.length > 0) {
                  emptyScreenRefills += 1;
                  const count = (screenedEmptyAttempts.get(nextBand) ?? 0) + 1;
                  screenedEmptyAttempts.set(nextBand, count);
                  // Refill again using the rejected heads as exclusions;
                  // after two all-transparent batches try another band.
                  if (count >= 2) exhausted.add(nextBand);
                } else {
                  exhausted.add(nextBand);
                  working = { ...working, exhaustedBands: [...new Set([...(working.exhaustedBands ?? []), nextBand])] };
                }
                persist(working);
                continue;
              }
              persist(working);
            }
            candidate = queue.splice(index, 1)[0] ?? null;
          }
          if (!candidate) throw new Error('no items');
          working = { ...working, queue: [...queue], currentItem: candidate };
          persist(working);
          let ready: LevelTestItem;
          try {
            ready = await prepareItem(candidate);
          } catch (cause) {
            if (!(cause instanceof LevelTestChoiceRejectedError)) throw cause;
            const head = candidate.head;
            working = { ...working, queue: [...queue], currentItem: undefined, rejectedHeads: [...new Set([...(working.rejectedHeads ?? []), head])] };
            persist(working);
            replacements += 1;
            logwarn('[LP Web] level-test replacing rejected item', { head, reason: cause.message, replacements });
            candidate = null;
            if (replacements >= MAX_REPLACEMENTS) throw cause;
            continue;
          }

          const nextRun: LevelTestRunSnapshot = { ...working, queue, currentItem: ready };
          persist(nextRun);
          // Prefetch only if the correct and incorrect branches agree on the
          // next candidate. Never generate model options for the whole pool.
          const next = levelTestPrefetchCandidate(nextRun.state, nextRun.ladder.map(rung => rung.numeric).filter(band => !exhausted.has(band)), queue, ready);
          const pair = { l1: args.l1, l2: args.l2, l1Name: args.l1Name, l2Name: args.l2Name };
          if (next && next.cognateScreenKey === levelTestCognateKey(pair, next)) void prepareItem(next).catch(() => undefined);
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
          persist({ ...working, queue, currentItem: candidate });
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
    [fetchBlock, persist, prepareItem, screenCandidates, args.l1, args.l2, args.l1Name, args.l2Name],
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

      const bands = [1, 2, 3, 4, 5, 6, 7];
      const first = await fetchBlock(run, bands);
      run.ladder = first.response.bands;
      run.scaleVersion = first.response.scaleVersion;
      run.queue = first.items;
      run.exhaustedBands = run.ladder.map(rung => rung.numeric).filter(band => !run.queue.some(entry => entry.band === band));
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
      if (!run || !item || run.currentItem?.id !== item.id) return;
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
        currentItem: undefined,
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
    void advance({ ...run, exhaustedBands: undefined });
  }, [advance, start]);

  const skipItem = useCallback(() => {
    const run = runRef.current;
    if (!run) { void start(); return; }
    // A validation rejection was already removed. Only skip an actual failed
    // or displayed candidate, never the next valid waiting question.
    const head = failedHeadRef.current ?? run.currentItem?.head ?? item?.head;
    const next = head ? {
      ...run,
      queue: run.queue.filter(entry => entry.head !== head),
      currentItem: undefined,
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
