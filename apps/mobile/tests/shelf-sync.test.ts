import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The mobile shelf upload's **wire format**, pinned.
 *
 * It shipped broken once: `uploadShelfFile` sent each part as React Native's
 * `{ uri, name, type }` FormData descriptor, which the app's global `fetch` —
 * Expo's own, installed by `expo/winter` — rejects with
 * `Unsupported FormDataPart implementation`. Every mobile upload (image shelf,
 * recordings) failed at the part, and the release built from that code reported
 * it only as "Couldn't sync this item" (2026-12-10, SPEC-113 § Client uploads
 * and the production gate).
 *
 * These tests call the real function with a capturing `FormData` and assert the
 * part it appends is the shape Expo's converter handles: something with
 * `bytes()`, an explicit filename and content type, and no `uri` property.
 */

const captured = vi.hoisted(() => ({
  /** Every FormData the upload path built, as its appended parts. */
  forms: [] as Array<Array<[string, unknown]>>,
  /** Request bodies/headers that reached the network layer. */
  requests: [] as Array<{ url: string; init?: RequestInit }>,
  /** Directories the download path created before writing. */
  madeDirs: [] as string[],
  /** `downloadAsync` destinations, in call order. */
  downloads: [] as Array<{ url: string; to: string }>,
}));

/** React Native's FormData takes any value (its converter decides later). */
class CapturingFormData {
  parts: Array<[string, unknown]> = [];
  append(name: string, value: unknown) {
    this.parts.push([name, value]);
    captured.forms.push(this.parts);
  }
}

vi.stubGlobal('FormData', CapturingFormData);

vi.mock('expo-file-system', () => ({
  File: class {
    uri: string;
    constructor(uri: string) {
      this.uri = uri;
    }
  },
}));

vi.mock('expo-file-system/legacy', () => ({
  deleteAsync: async () => {},
  makeDirectoryAsync: async (dir: string) => {
    captured.madeDirs.push(dir);
  },
  downloadAsync: async (url: string, to: string) => {
    captured.downloads.push({ url, to });
    return { status: 200 };
  },
  moveAsync: async () => {},
  readAsStringAsync: async () => '',
}));

vi.mock('@/lib/logger', () => ({ log: () => {}, logwarn: () => {}, logerr: () => {} }));

vi.mock('@/lib/authenticated-fetch', () => ({
  authenticatedFetch: async (url: string, init?: RequestInit) => {
    captured.requests.push({ url, init });
    // The signed download URL for one shelf file (SPEC-130 `GET /books/<sha>/url`).
    if (url.includes('/url?')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ url: '/files/abc?token=t', mime: 'image/png', byteSize: 321 }),
      };
    }
    const isChunk = url.includes('/chunk?');
    return {
      ok: true,
      status: isChunk ? 200 : 201,
      json: async () => (isChunk ? { received: 0 } : { item: { sha256: 'a'.repeat(64) } }),
    };
  },
}));

import { downloadShelfFile, uploadBookCover, uploadShelfFile } from '../lib/shelf-sync';

const SHA = 'b'.repeat(64);
const BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);

beforeEach(() => {
  captured.forms = [];
  captured.requests = [];
  captured.madeDirs = [];
  captured.downloads = [];
});

describe('uploadShelfFile — multipart part shape', () => {
  it('sends the bytes as a `bytes()` part, not React Native’s uri descriptor', async () => {
    await uploadShelfFile({
      kind: 'image',
      sha256: SHA,
      mime: 'image/jpeg',
      bytes: BYTES,
      l2: 'fr',
      title: 'Panneau',
      ocrMarkdown: '# Panneau\n\nbody',
    });

    const chunkRequest = captured.requests.find((r) => r.url.includes('/chunk?'))!;
    expect(chunkRequest.url).toContain(`/files/${SHA}/chunk?`);
    expect(chunkRequest.url).toContain('kind=image');
    // No client-set Content-Type: the platform must add the multipart boundary.
    expect(chunkRequest.init?.headers).toBeUndefined();

    expect(captured.forms).toHaveLength(1);
    const parts = captured.forms[0]!;
    expect(parts).toHaveLength(1);
    const [field, part] = parts[0]!;
    expect(field).toBe('file');

    const value = part as { uri?: string; name?: string; type?: string; bytes?: () => unknown };
    // The exact shape Expo's fetch rejects — the bug this test guards.
    expect(value.uri).toBeUndefined();
    expect(typeof value.bytes).toBe('function');
    // A subarray view of the caller's buffer (no copy), so compare contents.
    expect(await value.bytes!()).toStrictEqual(BYTES);
    expect(value.name).toBe(`${SHA.slice(0, 12)}.part0`);
    expect(value.type).toBe('application/octet-stream');
  });

  it('keeps one part per 2 MiB and slices it without gaps', async () => {
    const big = new Uint8Array(2 * 1024 * 1024 + 10);
    await uploadShelfFile({ kind: 'image', sha256: SHA, mime: 'image/jpeg', bytes: big, l2: 'fr' });

    const chunkRequests = captured.requests.filter((r) => r.url.includes('/chunk?'));
    expect(chunkRequests).toHaveLength(2);
    expect(chunkRequests[0]!.url).toContain('total=2');
    expect(captured.forms).toHaveLength(2);

    const [first] = captured.forms[0]!;
    const [second] = captured.forms[1]!;
    expect(((first![1] as { bytes: () => Uint8Array }).bytes()).byteLength).toBe(2 * 1024 * 1024);
    expect(((second![1] as { bytes: () => Uint8Array }).bytes()).byteLength).toBe(10);
  });
});

describe('downloadShelfFile — destination directory', () => {
  /**
   * A device that holds no image for the current L2 has no
   * `image_reader/<l2>/` directory, and `downloadAsync` refuses a destination
   * whose parent is missing (`DirectoryNotExistsException`, iOS). Opening an
   * online-only image on such a device failed before the request was sent
   * (iPad 10, 2026-12-12); the download path creates the directory instead.
   */
  it('creates the target directory before downloading into it', async () => {
    const target = 'file:///documents/image_reader/es/abc123.png';

    await downloadShelfFile(SHA, 'image', target);

    // The parent, with a trailing slash — `downloadAsync` needs it to exist.
    expect(captured.madeDirs).toEqual(['file:///documents/image_reader/es/']);
    // Nothing is written to the final path until the whole file has landed,
    // and the signed URL is fetched with no auth header (it carries its token).
    expect(captured.downloads).toEqual([
      {
        url: expect.stringMatching(/\/files\/abc\?token=t$/),
        to: `${target}.part`,
      },
    ]);
  });
});

it('posts a cover to the ebook slot using an Expo byte part', async () => {
  const { filePart } = await import('../lib/form-data-part');
  const part = filePart({ name: 'cover.jpg', type: 'image/jpeg', bytes: () => BYTES });
  await uploadBookCover(SHA, part);
  expect(captured.requests[0]?.url).toMatch(/\/files$/);
  expect(Object.fromEntries(captured.forms[0]!)).toMatchObject({
    ownerId: SHA, ownerType: 'book', slot: 'cover', kind: 'ebook_cover', file: part,
  });
});
