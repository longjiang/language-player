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
