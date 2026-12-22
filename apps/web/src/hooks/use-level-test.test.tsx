// @vitest-environment jsdom
import { describe, expect, it, beforeEach, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useLevelTest } from '@/hooks/use-level-test';
import { LevelTestChoiceRejectedError } from '@langplayer/utils';

const mocks = vi.hoisted(() => ({
  levelTestItems: vi.fn(),
  generate: vi.fn(),
}));

vi.mock('@langplayer/api-client', () => ({
  useDictionary: () => ({ levelTestItems: mocks.levelTestItems }),
}));

vi.mock('@/lib/level-test', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/level-test')>();
  return {
    ...actual,
    getLevelTestChoiceManager: () => ({ generate: mocks.generate }),
  };
});

vi.mock('@/lib/logger', () => ({ log: vi.fn(), logwarn: vi.fn() }));

const BANDS = [
  { value: 'Pre-A1', numeric: 1, count: 236, cumulative: 236 },
  { value: 'A1', numeric: 2, count: 237, cumulative: 473 },
  { value: 'A2', numeric: 3, count: 484, cumulative: 957 },
  { value: 'B1', numeric: 4, count: 970, cumulative: 1927 },
  { value: 'B2', numeric: 5, count: 1940, cumulative: 3867 },
  { value: 'C1', numeric: 6, count: 3905, cumulative: 7772 },
  { value: 'C2', numeric: 7, count: 7764, cumulative: 15536 },
];

function served(head: string, numeric: number) {
  return {
    head,
    numeric,
    pos: 'noun',
    pronunciation: '',
    entryId: '1',
    dictId: 'wiktionary',
    entry: { definitions: [`definition of ${head}`], dictionary: { id: 'wiktionary' } },
  };
}

describe('useLevelTest (SPEC-127)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mocks.levelTestItems.mockResolvedValue({
      available: true,
      l2: 'fr',
      scale: 'cefr',
      scaleVersion: 'cov-2026-12',
      bands: BANDS,
      items: [served('calme', 4), served('parc', 4), served('journal', 4)],
    });
    mocks.generate.mockResolvedValue({
      choices: [
        { id: 'c0', text: 'calm' },
        { id: 'c1', text: 'a boat' },
        { id: 'c2', text: 'a cat' },
        { id: 'c3', text: 'a rug' },
      ],
      correctChoiceId: 'c0',
      keySource: 'entry',
    });
  });

  /**
   * Regression: `start()` used to hold the single-flight guard while calling
   * `advance()`, which returned immediately because the guard was set. The
   * screen sat on "generating the choices…" forever and the confound request
   * was never sent (a HAR with no `/chatgpt` entry).
   */
  it('reaches the first item after start', async () => {
    const { result } = renderHook(() =>
      useLevelTest({ l2: 'fr', l1: 'en', l2Name: 'French', l1Name: 'English', startBand: 4 }),
    );

    act(() => {
      result.current.start();
    });

    await waitFor(() => expect(result.current.phase).toBe('running'), { timeout: 4000 });
    expect(result.current.item?.head).toBe('calme');
    expect(result.current.item?.choices).toHaveLength(4);
    expect(result.current.answered).toBe(0);
    // The first call builds the item on screen; the rest are the prefetch of
    // the queue behind it, which is why the count is not exactly 1.
    expect(mocks.generate).toHaveBeenCalled();
    expect(mocks.generate.mock.calls[0]?.[0]).toMatchObject({ head: 'calme', band: 4 });
    const heads = mocks.generate.mock.calls.map((call) => (call[0] as { head: string }).head);
    expect(heads.every((head) => ['calme', 'parc', 'journal'].includes(head))).toBe(true);
  });

  it('answers an item, records it, and moves to the next', async () => {
    const { result } = renderHook(() =>
      useLevelTest({ l2: 'fr', l1: 'en', l2Name: 'French', l1Name: 'English', startBand: 4 }),
    );

    act(() => {
      result.current.start();
    });
    await waitFor(() => expect(result.current.item).not.toBeNull(), { timeout: 4000 });

    act(() => {
      result.current.answer(result.current.item!.correctChoiceId!, 1200);
    });

    await waitFor(() => expect(result.current.answered).toBe(1), { timeout: 4000 });
    await waitFor(() => expect(result.current.phase).toBe('running'), { timeout: 4000 });
    expect(result.current.item?.head).not.toBe('calme');
  });

  it('keeps the chosen and correct option texts for the answer review', async () => {
    const { result } = renderHook(() =>
      useLevelTest({ l2: 'fr', l1: 'en', l2Name: 'French', l1Name: 'English', startBand: 4 }),
    );
    act(() => {
      result.current.start();
    });
    await waitFor(() => expect(result.current.item).not.toBeNull(), { timeout: 4000 });

    act(() => {
      result.current.answer(result.current.item!.choices![0]!.id, 900);
    });
    await waitFor(() => expect(result.current.answered).toBe(1), { timeout: 4000 });

    const raw = window.localStorage.getItem('zthLevelTest:fr:run');
    expect(raw).toBeTruthy();
    const run = JSON.parse(raw!) as { state: { responses: { chosen?: string; answer?: string }[] } };
    expect(run.state.responses[0]?.chosen).toBeTruthy();
    expect(run.state.responses[0]?.answer).toBeTruthy();
  });

  it('surfaces a generation failure as a retryable error instead of hanging', async () => {
    mocks.generate.mockRejectedValue(new Error('HTTP 500'));
    const { result } = renderHook(() =>
      useLevelTest({ l2: 'fr', l1: 'en', l2Name: 'French', l1Name: 'English', startBand: 4 }),
    );

    act(() => {
      result.current.start();
    });

    await waitFor(() => expect(result.current.phase).toBe('error'), { timeout: 4000 });
    expect(result.current.error).toBe('HTTP 500');
  });
  it('automatically replaces the rejected Korean word without counting it as answered or exposed', async () => {
    const valid = { choices: [{ id: 'a', text: 'definition' }], correctChoiceId: 'a', keySource: 'entry' };
    mocks.levelTestItems.mockResolvedValue({ available: true, l2: 'ko', scale: 'cefr', bands: BANDS,
      items: [served('제치다', 6), served('다음', 6)] });
    mocks.generate.mockImplementation(async ({ head }) => {
      if (head === '제치다') throw new LevelTestChoiceRejectedError('longest');
      return valid;
    });
    const { result } = renderHook(() => useLevelTest({ l2: 'ko', l1: 'en', l2Name: 'Korean', l1Name: 'English', startBand: 6 }));
    act(() => result.current.start());
    await waitFor(() => expect(result.current.item?.head).toBe('다음'));
    expect(result.current.answered).toBe(0);
    expect(JSON.parse(localStorage.getItem('zthLevelTest:ko:run')!).rejectedHeads).toEqual(['제치다']);
    expect(localStorage.getItem('zthLevelTestExposure:ko')).toBeNull();
  });

  it('retries an initial fetch failure and skips the true failed question', async () => {
    mocks.levelTestItems.mockRejectedValueOnce(new Error('network'));
    const valid = { choices: [{ id: 'a', text: 'definition' }], correctChoiceId: 'a', keySource: 'entry' };
    mocks.generate.mockImplementation(async ({ head }) => {
      if (head === 'calme') throw new Error('transport');
      return valid;
    });
    const { result } = renderHook(() => useLevelTest({ l2: 'fr', l1: 'en', l2Name: 'French', l1Name: 'English' }));
    act(() => result.current.start());
    await waitFor(() => expect(result.current.phase).toBe('error'));
    expect(result.current.error).toBe('network');
    act(() => result.current.retryItem());
    await waitFor(() => expect(result.current.error).toBe('transport'));
    act(() => result.current.skipItem());
    await waitFor(() => expect(result.current.item?.head).toBe('parc'));
    expect(result.current.answered).toBe(0);
    expect(JSON.parse(localStorage.getItem('zthLevelTest:fr:run')!).rejectedHeads).toEqual(['calme']);
  });

});
