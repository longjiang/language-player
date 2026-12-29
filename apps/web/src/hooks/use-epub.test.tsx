// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useEpub } from './use-epub';

const stored = vi.hoisted(() => ({
  id: 'a'.repeat(64),
  data: new ArrayBuffer(4),
  meta: { fileName: 'Zaha.epub', language: 'es', coverUrl: 'cover', lastLocation: {spineIndex: 0, blockIndex: 3, offset: 4} },
}));
const mocks = vi.hoisted(() => ({
  portable: vi.fn(async (_location: object) => ({})),
  hash: vi.fn(),
  pdfInfo: vi.fn(),
  save: vi.fn(),
  update: vi.fn(async (): Promise<void> => undefined),
  queue: vi.fn(),
  open: vi.fn(async () => ({
    coverUrl: 'cover', spine: [{}], toc: [], pageProgressionDir: 'ltr',
    tocMarkers: async () => [], toPortableLocation: (location: object) => mocks.portable(location),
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
  PROGRESS_PULL_TIMEOUT_MS: 5000, queueProgress: mocks.queue, installProgressFlushHooks: vi.fn(), fetchProgress: async () => [],
  portableFromRow: vi.fn(), deleteProgress: vi.fn(),
}));
vi.mock('@/lib/pdf-book', () => ({ pdfInfo: mocks.pdfInfo, renderPdfPage: vi.fn() }));

beforeEach(() => vi.clearAllMocks());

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

it('returns the local resume position even when writing metadata has stalled', async () => {
  let release!: () => void;
  mocks.update.mockImplementationOnce(() => new Promise<void>(resolve => { release = resolve; }));
  const {result} = renderHook(useEpub);
  await act(async () => {
    expect(await result.current.openBook(stored.id, {skipCover: true})).toEqual(stored.meta.lastLocation);
  });
  expect(result.current.book).not.toBeNull();
  expect(mocks.queue).not.toHaveBeenCalled();
  await act(async () => release());
  expect(mocks.queue).toHaveBeenCalledWith(expect.objectContaining({bookId: stored.id}));
});

it('does not allow delayed open-time sync to replace a later page turn', async () => {
  let release!: (position: object) => void;
  mocks.portable.mockImplementationOnce(() => new Promise<object>(resolve => { release = resolve; }));
  const {result} = renderHook(useEpub);
  await act(async () => {
    expect(await result.current.openBook(stored.id, {skipCover: true})).toEqual(stored.meta.lastLocation);
  });
  const later = {spineIndex: 0, blockIndex: 5, offset: 0};
  await act(async () => result.current.saveLocation(later));
  expect(mocks.queue).toHaveBeenCalledTimes(1);
  await act(async () => release({}));
  expect(mocks.queue).toHaveBeenCalledTimes(1);
});

it('distinguishes a provisional PDF page count from actual metadata before source landing',async()=>{
  const prior=stored.meta.fileName;
  stored.meta.fileName='Fixture.pdf';
  let release!: (value:{pageCount:number;outline:unknown[]})=>void;
  mocks.pdfInfo.mockImplementationOnce(()=>new Promise(resolve=>{release=resolve;}));
  const {result}=renderHook(useEpub);
  try{
    await act(async()=>{await result.current.openBook(stored.id,{skipCover:true});});
    expect(result.current.pdfDoc).toMatchObject({pageCount:1,pageCountReady:false});
    await act(async()=>release({pageCount:85,outline:[]}));
    expect(result.current.pdfDoc).toMatchObject({pageCount:85,pageCountReady:true});
    expect(mocks.update).toHaveBeenCalledWith(stored.id, expect.objectContaining({ pdfPageCount: 85 }));
  }finally{stored.meta.fileName=prior;}
});
