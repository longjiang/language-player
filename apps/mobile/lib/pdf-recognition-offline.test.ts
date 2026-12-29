import { beforeEach, describe, expect, it, vi } from 'vitest';

const fixture = vi.hoisted(() => ({
  offline: true,
  files: new Map<string, string>(),
  read: vi.fn(),
  write: vi.fn(),
  render: vi.fn(),
  send: vi.fn(),
  embedded: vi.fn(),
}));

vi.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  EncodingType: { Base64: 'base64' },
  readAsStringAsync: fixture.read,
  writeAsStringAsync: fixture.write,
}));
vi.mock('../modules/pdf-render/src', () => ({ renderPdfPage: fixture.render, getMarkablePdfPageText: fixture.embedded, isPdfRenderAvailable: () => true }));
vi.mock('@/lib/epub-store', () => ({ LIBRARY_DIR: 'file:///local/' }));
vi.mock('@/lib/api-url', () => ({ PYTHON_API_URL: 'https://example.test' }));
vi.mock('@/lib/authenticated-fetch', () => ({ authenticatedFetch: fixture.send }));
vi.mock('@/lib/logger', () => ({ log: vi.fn() }));
vi.mock('@/lib/offline-mode', () => ({ isOfflineModeEnabled: () => false, OfflineModeError: class extends Error { name = 'OfflineModeError'; } }));
vi.mock('@/lib/reader-recognition-state', async () => {
  const actual = await import('./reader-recognition-state');
  return { ...actual, isRecognitionOffline: () => fixture.offline };
});
vi.mock('./connectivity', () => ({ getConnectivity: () => 'online' }));
// Both paths resolve to the same module under the native Vitest alias. Keep
// both exports in either mock so the last registration cannot erase the error.
vi.mock('./offline-mode', () => ({ isOfflineModeEnabled: () => false, OfflineModeError: class extends Error { name = 'OfflineModeError'; } }));

import { ocrPdfPage } from './pdf-reader';

const digest = 'a'.repeat(64);
const document = 'file:///doc.pdf';
const cache = (page: number) => `file:///cache/pdf-ocr-v1-${digest}-${page}`;

describe('native PDF text conversion offline', () => {
  beforeEach(() => {
    fixture.offline = true;
    fixture.files.clear();
    fixture.read.mockReset().mockImplementation(async (key: string) => {
      const value = fixture.files.get(key);
      if (!value) throw new Error('Missing');
      return value;
    });
    fixture.write.mockReset().mockImplementation(async (key: string, value: string) => { fixture.files.set(key, value); });
    fixture.render.mockReset();
    fixture.send.mockReset();
    fixture.embedded.mockReset().mockResolvedValue(null);
  });

  it('opens recognized text offline without a render, network lookup, or timestamp rewrite', async () => {
    const expired = JSON.stringify({ md: 'Cached text', expires: 10 });
    fixture.files.set(cache(1), expired);
    await expect(ocrPdfPage(document, 1, { digest })).resolves.toBe('Cached text');
    expect(fixture.render).not.toHaveBeenCalled();
    expect(fixture.send).not.toHaveBeenCalled();
    expect(fixture.write).not.toHaveBeenCalled();
    expect(fixture.files.get(cache(1))).toBe(expired);
  });

  it('does not render or upload an uncached offline page, then retries that page after reconnect', async () => {
    await expect(ocrPdfPage(document, 2, { digest })).rejects.toMatchObject({ name: 'OfflineModeError' });
    expect(fixture.render).not.toHaveBeenCalled();
    expect(fixture.send).not.toHaveBeenCalled();
    fixture.offline = false;
    fixture.send.mockResolvedValue(new Response(JSON.stringify({ pdf_cache: 1, response: 'New text' })));
    await expect(ocrPdfPage(document, 2, { digest })).resolves.toBe('New text');
    expect(fixture.send.mock.calls[0]?.[1]?.body).toContain('"pdf_page":2');
    expect(fixture.render).not.toHaveBeenCalled();
  });

  it('never clobbers cached text during a known-offline forced attempt', async () => {
    const old = JSON.stringify({ md: 'Prior text', expires: Date.now() + 60000 });
    fixture.files.set(cache(3), old);
    await expect(ocrPdfPage(document, 3, { digest, fresh: true })).rejects.toMatchObject({ name: 'OfflineModeError' });
    expect(fixture.files.get(cache(3))).toBe(old);
    expect(fixture.send).not.toHaveBeenCalled();
  });
});


it('uses the same assisted prompt for a lookup and a raster upload, not a legacy cache result', async () => {
  fixture.offline = false;
  fixture.files.clear();
  fixture.files.set(cache(21), JSON.stringify({ md: 'Old OCR', expires: Date.now() + 60000 }));
  fixture.embedded.mockResolvedValue('Synthetic embedded text');
  fixture.render.mockResolvedValue({ uri: 'file:///synthetic.png' });
  fixture.files.set('file:///synthetic.png', 'QQ==');
  fixture.send.mockReset().mockResolvedValueOnce(new Response(JSON.stringify({ pdf_cache: 1, response: null })))
    .mockResolvedValueOnce(new Response(JSON.stringify({ response: 'Recovered text' })));
  await expect(ocrPdfPage(document, 21, { digest })).resolves.toBe('Recovered text');
  const lookup = JSON.parse(fixture.send.mock.calls[0]![1].body);
  const upload = JSON.parse(fixture.send.mock.calls[1]![1].body);
  expect(lookup.prompt).toBe(upload.prompt);
  expect(upload.prompt).toContain('Synthetic embedded text');
  expect(upload.image).toContain('data:image/png;base64');
  expect(fixture.embedded).toHaveBeenCalledWith(document, 21);
  expect(fixture.files.has(`file:///cache/pdf-ocr-v2-embedded-${digest}-21`)).toBe(true);
});
