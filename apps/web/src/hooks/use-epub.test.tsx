// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useEpub } from './use-epub';

const stored = vi.hoisted(() => ({
  id: 'a'.repeat(64),
  data: new ArrayBuffer(4),
  meta: { fileName: 'Zaha.epub', language: 'es', coverUrl: 'cover', lastLocation: {spineIndex: 0, blockIndex: 3, offset: 4} },
}));
const mocks = vi.hoisted(() => ({
  hash: vi.fn(),
  save: vi.fn(),
  update: vi.fn(async () => undefined),
  queue: vi.fn(),
  open: vi.fn(async () => ({
    coverUrl: 'cover', spine: [{}], toc: [], pageProgressionDir: 'ltr',
    tocMarkers: async () => [], toPortableLocation: async () => ({}),
  })),
}));
vi.mock('@/lib/epub-book', () => ({ EpubBook: { open: mocks.open }, normalizeLanguageCode: (s: string) => s }));
vi.mock('@/lib/epub-store', () => ({
  sha256Hex: mocks.hash, saveEpub: mocks.save, updateEpubMeta: mocks.update,
  loadEpub: async () => stored, loadBookIndex: async () => [{spineIndex: 0, text: '', starts: []}],
  listEpubs: async () => [], deleteEpub: vi.fn(), saveBookIndex: vi.fn(), deleteBookIndex: vi.fn(),
  isUnreadableRecordError: () => false,
}));
vi.mock('@/lib/epub-sync', () => ({
  queueProgress: mocks.queue, installProgressFlushHooks: vi.fn(), fetchProgress: async () => [],
  portableFromRow: vi.fn(), deleteProgress: vi.fn(),
}));
vi.mock('@/lib/pdf-book', () => ({ pdfInfo: vi.fn(), renderPdfPage: vi.fn() }));

it('opens an already downloaded EPUB without hashing or importing it again', async () => {
  const {result} = renderHook(useEpub);
  await act(async () => {
    expect(await result.current.openBook(stored.id, {skipCover: true})).toEqual(stored.meta.lastLocation);
  });
  expect(result.current.openBookId).toBe(stored.id);
  expect(mocks.open).toHaveBeenCalledWith(stored.data);
  expect(mocks.hash).not.toHaveBeenCalled();
  expect(mocks.save).not.toHaveBeenCalled();
  expect(mocks.update).toHaveBeenCalledWith(stored.id, expect.objectContaining({lastLocation: stored.meta.lastLocation}));
  expect(mocks.queue).toHaveBeenCalledWith(expect.objectContaining({bookId: stored.id, l2: 'es'}));
});
