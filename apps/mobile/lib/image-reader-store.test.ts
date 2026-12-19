import { describe, it, expect, beforeEach, vi } from 'vitest';

/**
 * SPEC-090 § Persistence / § The gallery is per language.
 *
 * The mobile gallery used to live in component state and was lost on restart,
 * and it was global instead of per L2. These tests pin the properties the reader
 * depends on: a round-trip, per-language isolation, a restored selection (with a
 * first-image fallback), and the two failure modes the store must absorb (a
 * missing image file, an unreadable index).
 */

const store = new Map<string, string>();
/** In-memory file system — the gallery bytes live here, not in AsyncStorage. */
const files = new Map<string, string>();
let indexWriteFailure: Error | null = null;

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => store.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      if (indexWriteFailure) throw indexWriteFailure;
      store.set(key, value);
    },
    removeItem: async (key: string) => {
      store.delete(key);
    },
  },
}));

vi.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///documents/',
  EncodingType: { Base64: 'base64' },
  makeDirectoryAsync: async () => {},
  getInfoAsync: async (uri: string) => ({ exists: files.has(uri) }),
  writeAsStringAsync: async (uri: string, data: string) => {
    files.set(uri, data);
  },
  readAsStringAsync: async (uri: string) => {
    if (!files.has(uri)) throw new Error(`no such file: ${uri}`);
    return files.get(uri)!;
  },
  deleteAsync: async (uri: string) => {
    files.delete(uri);
  },
  readDirectoryAsync: async (dir: string) => {
    const prefix = dir.endsWith('/') ? dir : `${dir}/`;
    return [...files.keys()]
      .filter((uri) => uri.startsWith(prefix))
      .map((uri) => uri.slice(prefix.length))
      .filter((name) => !name.includes('/'));
  },
}));

vi.mock('@/lib/logger', () => ({
  log: () => {},
  logwarn: () => {},
  logerr: () => {},
}));

import {
  extForMime,
  imageFileUri,
  imageReaderDir,
  loadImageGallery,
  readImageDataUrl,
  saveImageGallery,
} from './image-reader-store';

const STORAGE_KEY = 'lp_image_reader_v1';
const PNG = 'data:image/png;base64,AAAA';

function entry(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    name: `${id}.png`,
    title: null as string | null,
    md: '',
    dataUrl: PNG as string | null,
    uri: PNG,
    addedAt: 1000,
    ...overrides,
  };
}

beforeEach(() => {
  store.clear();
  files.clear();
  indexWriteFailure = null;
});

describe('image reader gallery store', () => {
  it('writes the bytes to a file and the index to AsyncStorage (never base64 in AsyncStorage)', async () => {
    await saveImageGallery('en', { entries: [entry('img-1')], currentId: 'img-1' });

    const raw = store.get(STORAGE_KEY) ?? '';
    expect(raw).toContain('img-1');
    // The base64 payload is NOT in the index — only the file URI is.
    expect(raw).not.toContain('AAAA');

    expect(files.get(imageFileUri('en', 'img-1', 'png'))).toBe('AAAA');
    const gallery = await loadImageGallery('en');
    expect(gallery?.entries).toHaveLength(1);
    expect(gallery?.entries[0]!.uri).toBe(imageFileUri('en', 'img-1', 'png'));
  });

  it('restores the OCR result, title and error state', async () => {
    await saveImageGallery('ja', {
      entries: [entry('img-1', { md: '本文', title: '第一章' })],
      currentId: 'img-1',
    });
    const gallery = await loadImageGallery('ja');
    expect(gallery?.entries[0]).toMatchObject({ md: '本文', title: '第一章' });
  });

  it('keeps one gallery per language (an image does not leak across languages)', async () => {
    await saveImageGallery('zh', { entries: [entry('zh-1')], currentId: 'zh-1' });
    await saveImageGallery('ja', { entries: [entry('ja-1')], currentId: 'ja-1' });

    const zh = await loadImageGallery('zh');
    const ja = await loadImageGallery('ja');
    expect(zh?.entries.map((e) => e.id)).toEqual(['zh-1']);
    expect(ja?.entries.map((e) => e.id)).toEqual(['ja-1']);
    // Separate directories, so removing one language cannot touch the other.
    expect(zh?.entries[0]!.uri).toBe(imageFileUri('zh', 'zh-1', 'png'));
  });

  it('restores the selection the user last viewed', async () => {
    await saveImageGallery('ja', {
      entries: [entry('a'), entry('b'), entry('c')],
      currentId: 'b',
    });
    expect((await loadImageGallery('ja'))?.currentId).toBe('b');
  });

  it('falls back to the first image when the stored selection is gone', async () => {
    store.set(STORAGE_KEY, JSON.stringify({
      ja: {
        entries: [
          { id: 'a', name: 'a.png', title: null, md: '', uri: imageFileUri('ja', 'a', 'png'), addedAt: 1 },
          { id: 'b', name: 'b.png', title: null, md: '', uri: imageFileUri('ja', 'b', 'png'), addedAt: 2 },
        ],
        currentId: 'removed-image',
      },
    }));
    files.set(imageFileUri('ja', 'a', 'png'), 'AAAA');
    files.set(imageFileUri('ja', 'b', 'png'), 'AAAA');

    expect((await loadImageGallery('ja'))?.currentId).toBe('a');
  });

  it('drops an image whose file is gone instead of restoring a broken thumbnail', async () => {
    await saveImageGallery('ja', { entries: [entry('a'), entry('b')], currentId: 'b' });
    files.delete(imageFileUri('ja', 'a', 'png'));

    const gallery = await loadImageGallery('ja');
    expect(gallery?.entries.map((e) => e.id)).toEqual(['b']);
    // The pruned index is written back, so the loss is not re-reported forever.
    expect(store.get(STORAGE_KEY)).not.toContain('"id":"a"');
  });

  it('returns null (not a throw) when there is no stored gallery', async () => {
    await expect(loadImageGallery('ko')).resolves.toBeNull();
  });

  it('returns null when the index cannot be written, and keeps working in memory', async () => {
    indexWriteFailure = new Error('storage full');
    await expect(saveImageGallery('ja', { entries: [entry('a')], currentId: 'a' }))
      .resolves.toBeNull();
    await expect(loadImageGallery('ja')).resolves.toBeNull();
  });

  it('keeps prior recognized text and only the failure category after a recognition failure', async () => {
    await saveImageGallery('ja', {
      entries: [entry('a', { md: 'Prior text', recognitionFailure: 'timeout', detail: 'Private server response' })],
      currentId: 'a',
    });
    expect((await loadImageGallery('ja'))?.entries[0]).toMatchObject({ md: 'Prior text', recognitionFailure: 'timeout' });
    expect(store.get(STORAGE_KEY)).not.toContain('Private server response');
  });

  it('removing an image prunes its file', async () => {
    await saveImageGallery('ja', { entries: [entry('a'), entry('b')], currentId: 'a' });
    expect(files.has(imageFileUri('ja', 'a', 'png'))).toBe(true);

    await saveImageGallery('ja', {
      entries: [
        { ...entry('a'), dataUrl: null, uri: imageFileUri('ja', 'a', 'png') },
      ],
      currentId: 'a',
    });
    expect(files.has(imageFileUri('ja', 'b', 'png'))).toBe(false);
    expect(files.has(imageFileUri('ja', 'a', 'png'))).toBe(true);
  });

  it('rebuilds a data URL from a stored file for a restored entry', async () => {
    await saveImageGallery('ja', { entries: [entry('a')], currentId: 'a' });
    const gallery = await loadImageGallery('ja');
    await expect(readImageDataUrl(gallery!.entries[0]!.uri)).resolves.toBe('data:image/png;base64,AAAA');
  });

  it('keeps image files when the index is lost instead of pruning them', async () => {
    // Exactly the state an AsyncStorage reset leaves: bytes on disk, no index.
    // Before the guard, the next save wrote an empty index and then pruned
    // every file, turning a recoverable index loss into permanent data loss.
    files.set(imageFileUri('ru', 'a', 'png'), 'AAAA');
    await expect(loadImageGallery('ru')).resolves.toBeNull();

    await saveImageGallery('ru', { entries: [], currentId: null });

    expect(files.has(imageFileUri('ru', 'a', 'png'))).toBe(true);
  });

  it('refuses to prune a whole directory from an empty gallery', async () => {
    // Second belt, independent of the lost-index bookkeeping: an empty gallery
    // must never be read as "delete everything".
    files.set(imageFileUri('en', 'a', 'png'), 'AAAA');

    await saveImageGallery('en', { entries: [], currentId: null });

    expect(files.has(imageFileUri('en', 'a', 'png'))).toBe(true);
  });

  it('reads an extension from a bare mime as well as a data URL', () => {
    // A shelf row carries a plain mime, not a data URL: only the `data:` form
    // used to be parsed, so a PNG downloaded from the shelf was stored as
    // `<id>.jpg` and later rebuilt as a JPEG data URL.
    expect(extForMime('image/png')).toBe('png');
    expect(extForMime('image/webp')).toBe('webp');
    expect(extForMime('image/jpeg')).toBe('jpg');
    expect(extForMime('data:image/png;base64,AAAA')).toBe('png');
    // Unknown / empty input still lands on the reader's default copy format.
    expect(extForMime('')).toBe('jpg');
  });

  it('uses a per-language directory layout like the EPUB library', () => {
    expect(imageReaderDir('ja')).toBe('file:///documents/image_reader/ja/');
    // A missing L2 never produces a path that collides with a real language.
    expect(imageReaderDir('')).toBe('file:///documents/image_reader/untagged/');
  });
});
