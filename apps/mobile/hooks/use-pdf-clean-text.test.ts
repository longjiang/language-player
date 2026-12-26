// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { usePdfCleanText } from './use-pdf-clean-text';
import { useEpubPagination } from './use-epub-pagination';

vi.mock('@/hooks/use-translation-access', () => ({
  useTranslationAccess: () => ({ ownerId: 'fixture', fetcher: globalThis.fetch }),
}));
vi.mock('@/hooks/use-translation-demand-active',()=>({useTranslationDemandActive:()=>true}));
vi.mock('react-native', () => ({ useWindowDimensions: () => ({ width: 800, height: 1000 }) }));
vi.mock('@/lib/api-url', () => ({ PYTHON_API_URL: '' }));
vi.mock('@/lib/offline-mode', () => ({ isOfflineModeEnabled: () => false }));
vi.mock('@/lib/reader-recognition-state', () => ({ isRecognitionOffline: () => false }));
vi.mock('@/contexts/SettingsContext', () => ({ useSettingsContext: () => ({ tokenizedText: { zoom: 1 } }) }));
vi.mock('@/lib/logger', () => {
  const logger = { log: vi.fn(), logwarn: vi.fn(), logerr: vi.fn() };
  return { ...logger, readerLogger: logger, lemmatizeLogger: logger, translationLogger: logger };
});

const page34 = 'Uno.\n\nDos.\n\nTres.\n\nCuatro.';

it('restores cached clean text on page 34 after Show page, swipe to 35, return to 34 and Show clean text', async () => {
  const recognize = vi.fn(async () => page34);
  const { result, rerender } = renderHook(({ page, original }) => {
    const recognition = usePdfCleanText('benito', page, recognize);
    const pagination = useEpubPagination({
      text: recognition.text?.markdown ?? '',
      resetKey: `pdf-${page}`, preParsedBlocks: recognition.text?.blocks ?? null,
      singlePage: true, l1Code: 'en', l2Code: 'es', showTranslation: false,
    });
    return { recognition, pagination, original };
  }, { initialProps: { page: 34, original: false } });

  await act(async () => result.current.recognition.load(34));
  await waitFor(() => expect(result.current.pagination.visibleBlocks).toHaveLength(4));
  const saved = result.current.recognition.text;
  // Show page, then swipe away and back; no recognition while in Page View.
  rerender({ page: 34, original: true });
  act(() => result.current.recognition.cancelPending());
  rerender({ page: 35, original: true });
  await waitFor(() => expect(result.current.pagination.blocks).toBeNull());
  expect(result.current.recognition.text).toBeNull();
  rerender({ page: 34, original: true });
  rerender({ page: 34, original: false });
  await waitFor(() => {
    expect(result.current.recognition.text).toBe(saved);
    expect(result.current.pagination.visibleBlocks).toBe(saved?.blocks);
    expect(result.current.pagination.hasMeasured).toBe(true);
  });
  expect(recognize).toHaveBeenCalledTimes(1);
});

it('ignores a slow recognition response after swiping to another original page', async () => {
  let resolve!: (text: string) => void;
  const recognize = vi.fn((page: number) => page === 34
    ? new Promise<string>(done => { resolve = done; })
    : Promise.resolve('Page 35'));
  const { result, rerender } = renderHook((page: number) => usePdfCleanText('book', page, recognize), {
    initialProps: 34,
  });
  act(() => { void result.current.load(34); });
  expect(result.current.converting).toBe(true);
  act(() => result.current.cancelPending());
  rerender(35);
  await act(async () => result.current.load(35));
  await act(async () => { resolve('Late page 34'); });
  expect(result.current.text?.markdown).toBe('Page 35');
  expect(result.current.converting).toBe(false);
  expect(result.current.failure).toBeNull();
});

it('shows a recoverable failure for unrenderable markdown and retries fresh; retains prior good result on re-recognition failure', async () => {
  const recognize = vi.fn()
    .mockResolvedValueOnce('---')
    .mockResolvedValueOnce('Corrected text')
    .mockResolvedValueOnce('   ');
  const { result } = renderHook(() => usePdfCleanText('book', 34, recognize));
  await act(async () => result.current.load(34));
  expect(result.current.text).toBeNull();
  expect(result.current.failure).toMatchObject({ page: 34, kind: 'failed', freshRetry: true });
  await act(async () => result.current.load(34, result.current.failure?.freshRetry));
  expect(recognize).toHaveBeenLastCalledWith(34, true);
  expect(result.current.text?.markdown).toBe('Corrected text');
  expect(result.current.failure).toBeNull();
  await act(async () => result.current.load(34, true));
  expect(result.current.text?.markdown).toBe('Corrected text');
  expect(result.current.failure?.freshRetry).toBe(true);
});
