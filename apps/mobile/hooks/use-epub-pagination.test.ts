// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { readerSpeechNextMeasuredPage, useEpubPagination } from './use-epub-pagination';

const auth = vi.hoisted(() => ({ ownerId: 'fixture' as string | null }));
vi.mock('@/hooks/use-translation-access', () => ({
  useTranslationAccess: () => ({ ownerId: auth.ownerId, fetcher: globalThis.fetch }),
}));
vi.mock('react-native', () => ({ useWindowDimensions: () => ({ width: 800, height: 1000 }) }));
vi.mock('@/lib/parse-markdown', () => ({
  parseMarkdownBlocks: (text: string) => [{ kind: 'text', type: 'paragraph', text }],
}));
vi.mock('@/lib/api-url', () => ({ PYTHON_API_URL: '' }));
vi.mock('@/lib/offline-mode', () => ({ isOfflineModeEnabled: () => false }));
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
