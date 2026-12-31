// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { readerSpeechNextMeasuredPage, useEpubPagination } from './use-epub-pagination';

const auth = vi.hoisted(() => ({ ownerId: 'fixture' as string | null }));
vi.mock('@/hooks/use-translation-access', () => ({
  useTranslationAccess: () => ({ ownerId: auth.ownerId, fetcher: globalThis.fetch }),
}));
vi.mock('@/hooks/use-translation-demand-active',()=>({useTranslationDemandActive:()=>true}));
vi.mock('react-native', () => ({ useWindowDimensions: () => ({ width: 800, height: 1000 }) }));
vi.mock('@/lib/parse-markdown', () => ({
  parseMarkdownBlocks: (text: string) => [{ kind: 'text', type: 'paragraph', text }],
}));
vi.mock('@/lib/api-url', () => ({ PYTHON_API_URL: '' }));
const offline = vi.hoisted(() => ({ enabled: false, tokenize: vi.fn(async (text: string) => [{ text, lemmas: [] }]) }));
vi.mock('@/lib/offline-mode', () => ({ isOfflineModeEnabled: () => offline.enabled }));
vi.mock('@/lib/tokenizer', () => ({ lemmatizeText: offline.tokenize }));
vi.mock('@/contexts/SettingsContext', () => ({ useSettingsContext: () => ({ tokenizedText: { zoom: 1 } }) }));
vi.mock('@/lib/logger', () => {
  const logger = { log: vi.fn(), logwarn: vi.fn() };
  return { ...logger, readerLogger: logger, lemmatizeLogger: logger, translationLogger: logger };
});

it('translates consecutive PDF pages with identical local block indices', async () => {
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const { texts } = JSON.parse(String(init.body));
    return { ok: true, json: async () => url.endsWith('/translate_array')
      ? { translated_texts: [texts[0] === 'uno' ? 'one' : 'two'] }
      : { results: [[]] } };
  });
  try {
    const { result, rerender, unmount } = renderHook((text: string) => useEpubPagination({
      text, resetKey: text, singlePage: true, l1Code: 'en', l2Code: 'es', showTranslation: true,
    }), { initialProps: 'uno' });
    await waitFor(() => expect(result.current.blockTranslations[0]).toBe('one'));
    rerender('dos');
    await waitFor(() => expect(result.current.blockTranslations[0]).toBe('two'));
    unmount();
  } finally {
    vi.unstubAllGlobals();
  }
});

it('restores identical single-page markdown and pre-parsed blocks after reset', async () => {
  const text = 'same cached recognition';
  const blocks = [{ kind: 'text' as const, type: 'paragraph' as const, text, formats: [] }];
  const { result, rerender } = renderHook((resetKey: string) => useEpubPagination({
    text, resetKey, preParsedBlocks: blocks, singlePage: true,
    l1Code: 'en', l2Code: 'es', showTranslation: false,
  }), { initialProps: 'pdf-34' });
  await waitFor(() => expect(result.current.visibleBlocks).toBe(blocks));
  rerender('pdf-35');
  await waitFor(() => {
    expect(result.current.visibleBlocks).toBe(blocks);
    expect(result.current.hasMeasured).toBe(true);
  });
  rerender('pdf-34');
  await waitFor(() => {
    expect(result.current.visibleBlocks).toBe(blocks);
    expect(result.current.hasMeasured).toBe(true);
  });
});

it('rehydrates same markdown without pre-parsed blocks after single-page reset', async () => {
  const text = 'identical cached text';
  const { result, rerender } = renderHook((resetKey: string) => useEpubPagination({
    text, resetKey, singlePage: true, l1Code: 'en', l2Code: 'es', showTranslation: false,
  }), { initialProps: 'pdf-34' });
  await waitFor(() => expect(result.current.visibleBlocks?.length).toBe(1));
  rerender('pdf-35');
  await waitFor(() => expect(result.current.visibleBlocks?.length).toBe(1));
  expect(result.current.hasMeasured).toBe(true);
});

const paragraph = (text: string) => ({kind: 'text' as const, type: 'paragraph' as const, text, formats: []});
const image = {kind: 'image' as const, uri: 'fixture://image'};
const heights = (values: number[]) => values.map((height, i) => ({height, top: values.slice(0, i).reduce((a,b)=>a+b,0), origin:0}));
it('uses only the next page’s known measured blocks, respecting spine boundaries and image-only pages', () => {
  const blocks = [paragraph('Current.'), image, paragraph('First next. Later next.'), paragraph('Page after.')];
  const metrics = heights([100,20,80,100]);
  expect(readerSpeechNextMeasuredPage(blocks, 1, 4, 100, metrics, new Set())).toEqual(['First next.','Later next.']);
  expect(readerSpeechNextMeasuredPage(blocks, 1, 4, 100, metrics, new Set([2]))).toBeUndefined();
  expect(readerSpeechNextMeasuredPage(blocks, 1, 4, 100, heights([100,100,80,100]), new Set())).toBeUndefined();
  expect(readerSpeechNextMeasuredPage(blocks, 1, 3, 100, metrics, new Set())).toBeUndefined();
  expect(readerSpeechNextMeasuredPage(blocks, 1, 4, 100, [metrics[0], undefined, metrics[2], metrics[3]], new Set())).toBeUndefined();
});

it('offers the measured next-page sentence without navigation or progress writes', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ok:true,json:async()=>({results:[]})})));
  try {
    const blocks = [paragraph('Current.'), paragraph('Next first. Next second.'), paragraph('Later page.')];
    const onBlockChange = vi.fn();
    const { result } = renderHook(() => useEpubPagination({
      text:'', resetKey:'fixture', preParsedBlocks:blocks, l1Code:'en', l2Code:'es', showTranslation:false, onBlockChange,
    }));
    await waitFor(() => expect(result.current.blocks).toBe(blocks));
    expect(result.current.nextPageFirstSentences).toBeUndefined();
    act(() => {
      for (let i=0;i<blocks.length;i++) result.current.handleMeasureBlock(i,500,i*500,0);
    });
    await waitFor(() => expect(result.current.hasMeasured).toBe(true));
    expect(result.current.page).toBe(0);
    expect(result.current.nextPageFirstSentences).toEqual(['Next first.','Next second.']);
    // Initial page progress may be reported, but prefetch must never
    // report a later page's block or cause any new source selection.
    expect(onBlockChange.mock.calls.every(([index]) => index === 0)).toBe(true);
    expect(result.current.visibleBlocks?.[0]?.kind).toBe('text');
  } finally { vi.unstubAllGlobals(); }
});

it('keeps fixed source-page geometry mounted across translation and split changes', async () => {
  const send = vi.fn(async (url: string) => url.endsWith('/translate_array')
    ? Response.json({ translated_texts: ['one', 'two'] }) : Response.json({ results: [] }));
  vi.stubGlobal('fetch', send);
  try {
    const fixture = [paragraph('uno.'), paragraph('dos.')];
    const { result, rerender, unmount } = renderHook(({ showTranslation, translationSplit }) => useEpubPagination({
      text: '', resetKey: 'fixed-page-geometry', preParsedBlocks: fixture, singlePage: true, l1Code: 'en', l2Code: 'es', showTranslation, translationSplit,
    }), { initialProps: { showTranslation: false, translationSplit: 0.6 } });
    await waitFor(() => expect(result.current.visibleBlocks).toHaveLength(2));
    const nonce = result.current.measureNonce;
    const blocks = result.current.visibleBlocks;
    rerender({ showTranslation: true, translationSplit: 0.7 });
    expect(result.current.hasMeasured).toBe(true);
    expect(result.current.measureNonce).toBe(nonce);
    expect(result.current.visibleBlocks).toBe(blocks);
    rerender({ showTranslation: false, translationSplit: 0.6 });
    expect(result.current.hasMeasured).toBe(true);
    expect(result.current.measureNonce).toBe(nonce);
    expect(result.current.visibleBlocks).toBe(blocks);
    unmount();
  } finally { vi.unstubAllGlobals(); }
});

it('keeps the current reader page original-only as a guest, resumes on login and clears on logout',async()=>{
  const send=vi.fn(async(url:string)=>url.endsWith('/translate_array')
    ? Response.json({translated_texts:['one']}) : Response.json({results:[[]]}));
  vi.stubGlobal('fetch',send);
  auth.ownerId=null;
  try {
    const {result,rerender,unmount}=renderHook(()=>useEpubPagination({
      text:'uno',resetKey:'guest-fixture',singlePage:true,l1Code:'en',l2Code:'es',showTranslation:true
    }));
    await waitFor(()=>expect(result.current.hasMeasured).toBe(true));
    expect(send.mock.calls.filter(c=>c[0].endsWith('/translate_array'))).toHaveLength(0);
    expect(result.current.isTranslating).toBe(false);
    auth.ownerId='fixture';rerender();
    await waitFor(()=>expect(result.current.blockTranslations[0]).toBe('one'));
    expect(result.current.page).toBe(0);
    auth.ownerId=null;rerender();
    expect(result.current.blockTranslations).toEqual({});
    expect(result.current.page).toBe(0);
    unmount();
  } finally { auth.ownerId='fixture';vi.unstubAllGlobals(); }
});

it('opts into canonical context only with explicit mobile feature flag and full semantic source',async()=>{
 for(const enable of [false,true]){
  vi.stubEnv('EXPO_PUBLIC_LP_PARAGRAPH_CACHE_ENABLED',enable?'1':'0');
  const send=vi.fn(async(url:string,init:RequestInit)=>{
    const body=JSON.parse(String(init.body??'{}'));
    return url.endsWith('/translate_array')?Response.json({translated_texts:body.texts.map(()=> 'valid translation')}):Response.json({results:[]});
  });
  vi.stubGlobal('fetch',send);
  const blocks=[paragraph('uno'),paragraph('dos'),paragraph('tres')];
  const {result,unmount}=renderHook(()=>useEpubPagination({text:'',resetKey:'canonical-fixture',preParsedBlocks:blocks,canonicalTranslation:true,l1Code:'en',l2Code:'es',showTranslation:true}));
  await waitFor(()=>expect(result.current.blocks).toBe(blocks));
  act(()=>{for(let i=0;i<blocks.length;i++)result.current.handleMeasureBlock(i,200,i*200,0);});
  await waitFor(()=>expect(send.mock.calls.some(c=>c[0].endsWith('/translate_array'))).toBe(true));
  const body=JSON.parse(String(send.mock.calls.find(c=>c[0].endsWith('/translate_array'))![1].body));
  if(enable){
   expect(body.paragraph_context.segments).toEqual(blocks.map((b,i)=>({id:String(i),text:b.text})));
   expect(body.paragraph_context.target_ids).toEqual(body.texts.map((t:string)=>String(blocks.findIndex(b=>b.text===t))));
  }else expect(body.paragraph_context).toBeUndefined();
  unmount();vi.unstubAllGlobals();vi.unstubAllEnvs();
 }
});
it('stops automatic retries after three attempts for an unresolved page target',async()=>{
 vi.useFakeTimers();
 const send=vi.fn(async(url:string)=>url.endsWith('/translate_array')?Response.json({translated_texts:['']}):Response.json({results:[[]]}));
 vi.stubGlobal('fetch',send);
 try{
   const {result,unmount}=renderHook(()=>useEpubPagination({text:'uno',resetKey:'retry-fixture',singlePage:true,l1Code:'en',l2Code:'es',showTranslation:true}));
   for(let i=0;i<12;i++)await act(async()=>{await vi.advanceTimersByTimeAsync(1000);});
   expect(send.mock.calls.filter(c=>c[0].endsWith('/translate_array'))).toHaveLength(3);
   expect(result.current.isTranslating).toBe(false);
   expect(result.current.blockTranslations).toEqual({});
   await act(async()=>{await vi.advanceTimersByTimeAsync(60000);});
   expect(send.mock.calls.filter(c=>c[0].endsWith('/translate_array'))).toHaveLength(3);
   unmount();
 }finally{vi.useRealTimers();vi.unstubAllGlobals();}
});

it.each(['offline', 'failed network'])('re-tokenizes evicted pages through the %s path', async mode => {
  offline.enabled = mode === 'offline';
  offline.tokenize.mockClear();
  const send = vi.fn().mockRejectedValue(new Error('fixture offline'));
  vi.stubGlobal('fetch', send);
  const blocks = Array.from({ length: 40 }, (_, i) => paragraph('block ' + i));
  const { result, unmount } = renderHook(() => useEpubPagination({
    text: '', resetKey: 'long', preParsedBlocks: blocks, l1Code: 'en', l2Code: 'es', showTranslation: false,
  }));
  try {
    await waitFor(() => expect(result.current.blocks).toBe(blocks));
    act(() => blocks.forEach((_, i) => result.current.handleMeasureBlock(i, 180, 180 * i, 0)));
    const turn = async (page: number) => {
      const first = page * 4;
      await act(async () => {
        result.current.goToPage(page);
        result.current.onVisibleBlocksChange([first, first + 1, first + 2, first + 3]);
      });
      await waitFor(() => expect(result.current.tokenCache.get(first)?.[0]?.text).toBe('block ' + first));
    };
    for (let i = 0; i < 10; i++) await turn(i);
    expect(result.current.tokenCache.size).toBe(36);
    expect(result.current.tokenCache.has(0)).toBe(false);
    await turn(8);
    expect(offline.tokenize).toHaveBeenCalledTimes(40);
    await turn(0);
    expect(offline.tokenize).toHaveBeenCalledTimes(44);
    expect(send).toHaveBeenCalledTimes(offline.enabled ? 0 : 11);
  } finally {
    unmount();
    offline.enabled = false;
    vi.unstubAllGlobals();
  }
});

it('ignores a delayed batch after navigating back to a cached page', async () => {
  let finish!: (response: Response) => void;
  const send = vi.fn().mockResolvedValueOnce(Response.json({ results: [[{ text: 'first', lemmas: [] }]] }))
    .mockImplementationOnce(() => new Promise<Response>(resolve => { finish = resolve; }));
  vi.stubGlobal('fetch', send);
  const blocks = [paragraph('first'), paragraph('second')];
  const { result, unmount } = renderHook(() => useEpubPagination({
    text: '', resetKey: 'race', preParsedBlocks: blocks, l1Code: 'en', l2Code: 'es', showTranslation: false,
  }));
  try {
    await waitFor(() => expect(result.current.blocks).toBe(blocks));
    await act(async () => {
      blocks.forEach((_, i) => result.current.handleMeasureBlock(i, 500, i * 500, 0));
      result.current.onVisibleBlocksChange([0]);
    });
    act(() => { result.current.nextPage(); result.current.onVisibleBlocksChange([1]); });
    expect(result.current.loadingTokens).toBe(true);
    act(() => { result.current.prevPage(); result.current.onVisibleBlocksChange([0]); });
    await act(async () => finish(Response.json({ results: [[{ text: 'second', lemmas: [] }]] })));
    expect(result.current.loadingTokens).toBe(false);
    expect(result.current.tokenCache.has(1)).toBe(false);
    expect(result.current.tokenCache.get(0)?.[0]?.text).toBe('first');
    expect(send).toHaveBeenCalledTimes(2);
  } finally { unmount(); vi.unstubAllGlobals(); }
});

it('keeps the progress anchor and tokens on the second occurrence after an image', async () => {
  const repeated = paragraph('uno');
  const blocks = [repeated, paragraph('dos'), paragraph('tres'), paragraph('cuatro'),
    image, repeated, paragraph('seis')];
  const onBlockChange = vi.fn();
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const { texts } = JSON.parse(String(init.body));
    return Response.json(url.endsWith('/translate_array')
      ? { translated_texts: texts.map((text: string) => 'translation ' + text) }
      : { results: texts.map((text: string) => [{ text, lemmas: [] }]) });
  });
  const { result, unmount } = renderHook(() => useEpubPagination({
    text: '', resetKey: 'mixed', preParsedBlocks: blocks, l1Code: 'en', l2Code: 'es',
    showTranslation: true, onBlockChange,
  }));
  try {
    await waitFor(() => expect(result.current.blocks).toBe(blocks));
    act(() => blocks.forEach((_, i) => result.current.handleMeasureBlock(i, 180, 180 * i, 0)));
    await waitFor(() => expect(result.current.hasMeasured).toBe(true));
    act(() => result.current.goToPage(1));
    await waitFor(() => expect(result.current.visibleStartIdx).toBe(4));
    act(() => result.current.onVisibleBlocksChange([4, 5, 6]));
    await waitFor(() => expect(result.current.tokenCache.get(5)?.[0]?.text).toBe('uno'));
    expect(result.current.tokenCache.has(4)).toBe(false);
    await waitFor(() => expect(result.current.blockTranslations).toEqual({
      0: 'translation uno', 1: 'translation seis',
    }));
    expect(onBlockChange).toHaveBeenLastCalledWith(5);
  } finally {
    unmount();
    vi.unstubAllGlobals();
  }
});
