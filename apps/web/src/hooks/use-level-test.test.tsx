// @vitest-environment jsdom
import { describe, expect, it, beforeEach, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useLevelTest as webHook } from '@/hooks/use-level-test';
// Import for the runtime parity harness without pulling mobile's separate
// @/ module alias into the web TypeScript project.
const { useLevelTest: mobileHook } = await vi.importActual<{useLevelTest: typeof webHook}>('../../../mobile/hooks/use-level-test');
import { LevelTestChoiceRejectedError, createLevelTestState, nextLevelTestBand, recordLevelTestResponse, eligibleLevelTestBands, levelTestCognateKey } from '@langplayer/utils';

const mocks = vi.hoisted(() => ({
  levelTestItems: vi.fn(),
  generate: vi.fn(),
  screen: vi.fn(),
}));

vi.mock('@langplayer/api-client', () => ({
  useDictionary: () => ({ levelTestItems: mocks.levelTestItems }),
}));

vi.mock('@/lib/level-test', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/level-test')>();
  return {
    ...actual,
    getLevelTestChoiceManager: () => ({ generate: mocks.generate }),
    levelTestExcludeHeads: () => [],
    screenLevelTestCandidates: mocks.screen,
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

describe.each([['web', webHook], ['mobile', mobileHook]] as const)('useLevelTest %s (SPEC-127)', (_platform, useLevelTest) => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mocks.screen.mockImplementation(async (pair,items)=>({items:items.map((item:any)=>({...item,cognateScreenKey:levelTestCognateKey(pair,item)})),rejectedHeads:[]}));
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
    // One generated item and at most one outcome-invariant prefetch.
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

  it.each([['low learner / high prior', 6, false], ['high learner / low prior', 2, true]] as const)('adapts every response for %s over one 35-candidate request', async (_scenario, startBand, correct) => {
    const items = BANDS.flatMap(band => Array.from({length:5}, (_, i) => served(`b${band.numeric}-${i}`, band.numeric)));
    mocks.levelTestItems.mockResolvedValue({ available:true, l2:'fr', scale:'cefr', bands:BANDS, items });
    const {result} = renderHook(() => useLevelTest({ l2:'fr', l1:'en', l2Name:'French', l1Name:'English', startBand }));
    act(() => result.current.start());
    let expected = createLevelTestState(startBand);
    const seen = new Set<string>(); const selectedBands: number[] = [];
    for (let i=0;i<24;i++) {
      await waitFor(() => expect(result.current.item).not.toBeNull());
      const item = result.current.item!;
      expect(item.band).toBe(nextLevelTestBand(expected, eligibleLevelTestBands(expected, [1,2,3,4,5,6,7])));
      expect(seen.has(item.head)).toBe(false);
      seen.add(item.head); selectedBands.push(item.band);
      expected = recordLevelTestResponse(expected, { itemId:item.id, head:item.head, band:item.band, correct, choiceId:correct?'c0':'c1', elapsedMs:500, answeredAt:'' });
      act(() => result.current.answer(correct?'c0':'c1', 500));
      await waitFor(() => expect(result.current.answered).toBe(i+1));
      if (i<23) await waitFor(() => expect(result.current.item?.id).not.toBe(item.id));
    }
    await waitFor(() => expect(result.current.phase).toBe('finished'));
    expect(result.current.result?.answered).toBe(24);
    expect(result.current.result?.responses).toHaveLength(24);
    expect(result.current.result?.bands.every(b => b.items <= 5)).toBe(true);
    expect(selectedBands.slice(0,2)).toEqual([startBand-1,startBand+1]);
    expect(selectedBands.slice(0,12).some(b=>correct?b>=5:b<=2)).toBe(true);
    expect(mocks.levelTestItems).toHaveBeenCalledTimes(1);
    expect(mocks.levelTestItems.mock.calls[0]?.[0]).toMatchObject({ bands:[1,2,3,4,5,6,7], perBand:5 });
    expect(new Set(mocks.generate.mock.calls.map(([req]) => req.head))).toEqual(seen);
  }, 15000);

  it('refills only a selected band after rejection; retains the existing pool', async () => {
    mocks.levelTestItems.mockResolvedValueOnce({available:true,l2:'fr',scale:'cefr',bands:BANDS,items:[served('reject',3),served('other',5)]})
      .mockResolvedValueOnce({available:true,l2:'fr',scale:'cefr',bands:BANDS,items:[served('replacement',3)]});
    mocks.generate.mockImplementation(async ({head}) => {
      if (head==='reject') throw new LevelTestChoiceRejectedError('bad choices');
      return {choices:[{id:'c0',text:'correct'}],correctChoiceId:'c0',keySource:'model'};
    });
    const {result}=renderHook(()=>useLevelTest({l2:'fr',l1:'en',l2Name:'French',l1Name:'English',startBand:4}));
    act(()=>result.current.start());
    await waitFor(()=>expect(result.current.item?.head).toBe('replacement'));
    expect(mocks.levelTestItems.mock.calls[1]?.[0]).toMatchObject({bands:[3],perBand:5});
    expect(mocks.levelTestItems.mock.calls[1]?.[0].exclude).toEqual(expect.arrayContaining(['reject','other']));
    const run=JSON.parse(localStorage.getItem('zthLevelTest:fr:run')!);
    expect(run.queue.map((x:any)=>x.head)).toContain('other');
    expect(run.rejectedHeads).toEqual(['reject']);
    expect(run.state.responses).toHaveLength(0);
  });

  it('resumes the identical verified question without spending model calls on it', async () => {
    const first=renderHook(()=>useLevelTest({l2:'fr',l1:'en',l2Name:'French',l1Name:'English',startBand:4}));
    act(()=>first.result.current.start());
    await waitFor(()=>expect(first.result.current.phase).toBe('running'));
    const current=first.result.current.item;
    first.unmount();
    mocks.generate.mockClear();
    const resumed=renderHook(()=>useLevelTest({l2:'fr',l1:'en',l2Name:'French',l1Name:'English',startBand:4}));
    act(()=>resumed.result.current.resume());
    await waitFor(()=>expect(resumed.result.current.phase).toBe('running'));
    expect(resumed.result.current.item).toEqual(current);
    expect(mocks.generate.mock.calls.some(([req])=>req.head===current?.head)).toBe(false);
    expect(resumed.result.current.answered).toBe(0);
  });

  it('adopts an old FIFO snapshot without discarding answered questions or repeating capped bands', async () => {
    const state=createLevelTestState(4);
    for(let i=0;i<6;i++) state.responses.push({itemId:'old'+i,head:'old'+i,band:4,correct:false,choiceId:'c1',elapsedMs:500,answeredAt:''});
    const candidate=(head:string,band:number)=>({id:`${band}:${head}`,head,band,entry:{definitions:['meaning']}});
    localStorage.setItem('zthLevelTest:fr:run',JSON.stringify({id:'legacy',l2:'fr',scale:'cefr',ladder:BANDS,state,queue:[candidate('capped',4),...BANDS.filter(b=>b.numeric!==4).map(b=>candidate('b'+b.numeric,b.numeric))],startedAt:new Date().toISOString()}));
    const {result}=renderHook(()=>useLevelTest({l2:'fr',l1:'en',l2Name:'French',l1Name:'English',startBand:4}));
    act(()=>result.current.resume());
    await waitFor(()=>expect(result.current.phase).toBe('running'));
    expect(result.current.answered).toBe(6);
    expect(result.current.item?.band).toBe(nextLevelTestBand(state,[1,2,3,5,6,7]));
    expect(JSON.parse(localStorage.getItem('zthLevelTest:fr:run')!).state.responses).toEqual(state.responses);
    expect(mocks.levelTestItems).not.toHaveBeenCalled();
  });

  it('screens initial pool and refills before generating any clue-bearing candidate', async () => {
    mocks.levelTestItems.mockResolvedValueOnce({available:true,l2:'fr',scale:'cefr',bands:BANDS,items:[served('transparent',3),served('other',5)]})
      .mockResolvedValueOnce({available:true,l2:'fr',scale:'cefr',bands:BANDS,items:[served('transparent-again',3)]})
      .mockResolvedValueOnce({available:true,l2:'fr',scale:'cefr',bands:BANDS,items:[served('opaque',3)]});
    mocks.screen.mockImplementation(async(pair,items)=>{
      const rejected=items.filter((x:any)=>x.head.startsWith('transparent'));
      return {items:items.filter((x:any)=>!x.head.startsWith('transparent')).map((item:any)=>({...item,cognateScreenKey:levelTestCognateKey(pair,item)})),rejectedHeads:rejected.map((x:any)=>x.head)};
    });
    const {result}=renderHook(()=>useLevelTest({l2:'fr',l1:'en',l2Name:'French',l1Name:'English',startBand:4}));
    act(()=>result.current.start());
    await waitFor(()=>expect(result.current.item?.head).toBe('opaque'));
    expect(mocks.screen).toHaveBeenCalledTimes(3);
    expect(mocks.levelTestItems.mock.calls[2]?.[0].exclude).toEqual(expect.arrayContaining(['transparent','transparent-again','other']));
    expect(mocks.generate.mock.calls.some(([req])=>req.head.startsWith('transparent'))).toBe(false);
    expect(result.current.answered).toBe(0);
    expect(JSON.parse(localStorage.getItem('zthLevelTest:fr:run')!).rejectedHeads).toEqual(['transparent','transparent-again']);
  });

  it('pauses before generation on screen failure and retries the saved raw pool',async()=>{
    mocks.screen.mockRejectedValueOnce(new Error('screen offline'));
    mocks.levelTestItems.mockResolvedValue({available:true,l2:'fr',scale:'cefr',bands:BANDS,items:[served('low',3),served('mid',4),served('high',5)]});
    const {result}=renderHook(()=>useLevelTest({l2:'fr',l1:'en',l2Name:'French',l1Name:'English',startBand:4}));
    act(()=>result.current.start());
    await waitFor(()=>expect(result.current.error).toBe('screen offline'));
    expect(mocks.generate).not.toHaveBeenCalled();
    expect(JSON.parse(localStorage.getItem('zthLevelTest:fr:run')!).queue).toHaveLength(3);
    act(()=>result.current.retryItem());
    await waitFor(()=>expect(result.current.phase).toBe('running'));
    expect(mocks.levelTestItems).toHaveBeenCalledTimes(1);
    expect(result.current.answered).toBe(0);
  });

  it('restores an already shown legacy question offline even if its remaining pool has not been screened', async()=>{
    const prior={id:'4:calme',head:'calme',band:4,choices:[{id:'c0',text:'calm'}],correctChoiceId:'c0',entry:{definitions:['calm']}};
    localStorage.setItem('zthLevelTest:fr:run',JSON.stringify({id:'old-current',l2:'fr',scale:'cefr',ladder:BANDS,state:createLevelTestState(4),currentItem:prior,queue:[{id:'4:parc',head:'parc',band:4,entry:{definitions:['park']}}],startedAt:new Date().toISOString()}));
    mocks.screen.mockRejectedValue(new Error('offline'));
    const {result}=renderHook(()=>useLevelTest({l2:'fr',l1:'en',l2Name:'French',l1Name:'English',startBand:4}));
    act(()=>result.current.resume());
    await waitFor(()=>expect(result.current.phase).toBe('running'));
    expect(result.current.item).toEqual(prior);
    expect(mocks.screen).not.toHaveBeenCalled();
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it('bounds entirely transparent refills and leaves a retryable unscored run',async()=>{
    mocks.levelTestItems.mockResolvedValueOnce({available:true,l2:'fr',scale:'cefr',bands:BANDS,items:[served('first3',3),served('first5',5)]});
    let serial=0;
    mocks.levelTestItems.mockImplementation(async ({bands})=>({available:true,l2:'fr',scale:'cefr',bands:BANDS,items:[served('refill'+serial++,bands[0])]}));
    mocks.screen.mockImplementation(async (_pair,items)=>({items:[],rejectedHeads:items.map((i:any)=>i.head)}));
    const {result}=renderHook(()=>useLevelTest({l2:'fr',l1:'en',l2Name:'French',l1Name:'English',startBand:4}));
    act(()=>result.current.start());
    await waitFor(()=>expect(result.current.phase).toBe('error'));
    expect(mocks.levelTestItems).toHaveBeenCalledTimes(5);
    expect(mocks.generate).not.toHaveBeenCalled();
    expect(result.current.answered).toBe(0);
    expect(JSON.parse(localStorage.getItem('zthLevelTest:fr:run')!).rejectedHeads).toHaveLength(6);
  });

});
