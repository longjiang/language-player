import { beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({
  files: new Map<string, string | Uint8Array>(),
  dirs: new Set<string>(),
  fetch: vi.fn<typeof fetch>(),
}));
vi.mock('./connectivity', () => ({ getConnectivity: () => 'online' }));
vi.mock('./offline-mode', () => ({ isOfflineModeEnabled: () => false }));
vi.mock('expo/fetch', () => ({ fetch: mock.fetch }));
vi.mock('expo-file-system', () => ({
  File: class {
    constructor(readonly uri: string) {}
    create() {
      if (!mock.dirs.has(this.uri.slice(0, this.uri.lastIndexOf('/')))) throw new Error('Missing directory');
    }
    write(bytes: Uint8Array) { mock.files.set(this.uri, bytes); }
  },
}));
vi.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  makeDirectoryAsync: async (uri: string) => { mock.dirs.add(uri); },
  readAsStringAsync: async (uri: string) => {
    const value = mock.files.get(uri);
    if (typeof value !== 'string') throw new Error('File unavailable');
    return value;
  },
  writeAsStringAsync: async (uri: string, value: string) => { mock.files.set(uri, value); },
  getInfoAsync: async (uri: string) => ({ exists: mock.files.has(uri) || mock.dirs.has(uri) }),
  deleteAsync: async (uri: string) => {
    const under = uri.endsWith('/') ? uri : uri + '/';
    for (const key of mock.files.keys()) if (key === uri || key.startsWith(under)) mock.files.delete(key);
    for (const key of mock.dirs) if (key === uri || key.startsWith(under)) mock.dirs.delete(key);
  },
  moveAsync: async ({ from, to }: { from: string; to: string }) => {
    const value = mock.files.get(from);
    if (!value) throw new Error('missing original');
    mock.files.set(to, value);
    mock.files.delete(from);
  },
}));

import { clearDashboardPreviews, readDashboardPreview, writeDashboardPreview } from './dashboard-preview-cache';

const scope = 'account-a/en/es';
const feed = 'explore:news';
const preview = { id: 'v1', url: 'https://example.test/thumb' };

describe('native Dashboard preview disk cache', () => {
  beforeEach(async () => {
    await clearDashboardPreviews();
    mock.fetch.mockReset();
  });

  it('restores metadata and image bytes from disk and isolates account, pair and feed', async () => {
    mock.fetch.mockResolvedValue(new Response(new Uint8Array([3, 1, 4]), { headers: { 'content-type': 'image/jpeg' } }));
    await writeDashboardPreview(scope, feed, [{ title: 'Last good' }], [preview], () => true);
    vi.resetModules(); // Cold module/remount; the disk files alone restore the snapshot.
    const { readDashboardPreview: restored } = await import('./dashboard-preview-cache');
    const value = await restored(scope, feed);
    expect(value?.items).toEqual([{ title: 'Last good' }]);
    expect(mock.files.get(value!.images.v1!)).toEqual(new Uint8Array([3, 1, 4]));
    expect(await restored('account-b/en/es', feed)).toBeUndefined();
    expect(await restored('account-a/fr/es', feed)).toBeUndefined();
    expect(await restored(scope, 'explore:music')).toBeUndefined();
  });

  it('publishes empty success, skips stale writes, and keeps cards without an image', async () => {
    mock.fetch.mockResolvedValue(new Response('not an image', { headers: { 'content-type': 'video/mp4' } }));
    await writeDashboardPreview(scope, feed, ['useful'], [preview], () => true);
    expect(await readDashboardPreview(scope, feed)).toEqual({ items: ['useful'], images: {} });
    await writeDashboardPreview(scope, feed, [], [], () => false);
    expect((await readDashboardPreview(scope, feed))?.items).toEqual(['useful']);
    await writeDashboardPreview(scope, feed, [], [], () => true);
    expect((await readDashboardPreview(scope, feed))?.items).toEqual([]);
  });

  it('cannot repopulate metadata or files if sign-out runs during an image request', async () => {
    let resolve!: (res: Response) => void;
    const response = new Promise<Response>((r) => { resolve = r; });
    mock.fetch.mockReturnValue(response);
    const pending = writeDashboardPreview(scope, feed, ['private'], [preview], () => true);
    await vi.waitFor(() => expect(mock.fetch).toHaveBeenCalledOnce());
    await clearDashboardPreviews();
    resolve(new Response(new Uint8Array([1]), { headers: { 'content-type': 'image/jpeg' } }));
    await pending;
    expect(await readDashboardPreview(scope, feed)).toBeUndefined();
    expect(mock.files.size).toBe(0);
  });

  it('evicts the least recently visited language pair', async () => {
    for (let i = 0; i < 9; i++) {
      await writeDashboardPreview(`${scope}-${i}`, feed, [i], [], () => true);
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
    expect(await readDashboardPreview(`${scope}-0`, feed)).toBeUndefined();
    expect((await readDashboardPreview(`${scope}-8`, feed))?.items).toEqual([8]);
  });
});
