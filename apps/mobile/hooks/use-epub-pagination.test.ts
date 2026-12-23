// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { useEpubPagination } from './use-epub-pagination';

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
