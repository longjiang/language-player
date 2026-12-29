import { describe, it, expect } from 'vitest';
import {
  SHELF_CHUNK_BYTES,
  base64ByteLength,
  base64ToBytes,
  buildShelfCompletePayload,
  buildShelfInitPayload,
  buildShelfMetadataPayload,
  dataUrlMime,
  dataUrlToBytes,
  formatSize,
  groupByLanguage,
  maxSizeMb,
  parseDataUrl,
  planShelfItems,
  shelfChunkCount,
  shelfChunkQuery,
  shelfChunkRange,
  shelfKindQuery,
  type ShelfPlanItem,
} from './shelf-plan';

/**
 * The shelf's decision logic has to be exact in two places, because both are
 * promises the user acts on:
 *
 * - the first-enable dialog's lists ("this will be uploaded" / "this will be
 *   removed, and why"), which must match what the upload path then does;
 * - the size a data URL really occupies, because that number decides whether an
 *   image is over the shelf's cap and gets removed.
 *
 * The chunk arithmetic and the request bodies are pinned for the same reason:
 * a wrong `total` or a missing `ocrMarkdown: null` is a 400/415 from Flask, not
 * a visible failure.
 */

describe('base64 / data URLs', () => {
  it('counts the exact decoded byte length', () => {
    // RFC 4648 test vectors: "Man", "Ma", "M".
    expect(base64ByteLength('TWFu')).toBe(3);
    expect(base64ByteLength('TWE=')).toBe(2);
    expect(base64ByteLength('TQ==')).toBe(1);
    expect(base64ByteLength('')).toBe(0);
    // "ManTest" = 7 bytes, encoded as 8 chars + padding.
    expect(base64ByteLength('TWFuVGVzdA==')).toBe(7);
  });

  it('ignores whitespace and line breaks in the payload', () => {
    expect(base64ByteLength('TWFu\nVGVz\ndA==')).toBe(7);
  });

  it('decodes to the original bytes', () => {
    expect([...base64ToBytes('TWFu')]).toEqual([77, 97, 110]);
    expect([...base64ToBytes('TQ==')]).toEqual([77]);
    // Bytes that need '+' and '/' in base64 (0xfb 0xff 0xbf).
    const bytes = base64ToBytes('+/+/');
    expect([...bytes]).toEqual([0xfb, 0xff, 0xbf]);
  });

  it('splits a data URL into mime and payload', () => {
    expect(parseDataUrl('data:image/png;base64,TWFu')).toEqual({
      mime: 'image/png',
      base64: 'TWFu',
    });
    // A bare payload (no `data:` header) defaults to JPEG, which is what the
    // image reader's local copies are.
    expect(parseDataUrl('TWFu')).toEqual({ mime: 'image/jpeg', base64: 'TWFu' });
  });

  it('reads the declared mime and decodes a data URL', () => {
    expect(dataUrlMime('data:image/webp;base64,TWFu')).toBe('image/webp');
    expect([...dataUrlToBytes('data:image/png;base64,TWFu')]).toEqual([77, 97, 110]);
  });
});

describe('chunk arithmetic', () => {
  it('always asks for at least one part', () => {
    expect(shelfChunkCount(0)).toBe(1);
    expect(shelfChunkCount(1)).toBe(1);
    expect(shelfChunkCount(SHELF_CHUNK_BYTES)).toBe(1);
    expect(shelfChunkCount(SHELF_CHUNK_BYTES + 1)).toBe(2);
    expect(shelfChunkCount(SHELF_CHUNK_BYTES * 8)).toBe(8);
  });

  it('slices every part without gaps or overlap', () => {
    const size = SHELF_CHUNK_BYTES + 123;
    expect(shelfChunkRange(0, size)).toEqual({ start: 0, end: SHELF_CHUNK_BYTES });
    expect(shelfChunkRange(1, size)).toEqual({ start: SHELF_CHUNK_BYTES, end: size });
  });

  it('builds the chunk query the endpoint reads', () => {
    expect(
      shelfChunkQuery({ index: 2, total: 3, kind: 'ebook', mime: 'application/epub+zip' }),
    ).toBe('index=2&total=3&kind=ebook&mime=application%2Fepub%2Bzip');
    expect(shelfKindQuery('image')).toBe('?kind=image');
  });
});

describe('request payloads', () => {
  it('fills the /books/init defaults', () => {
    expect(
      buildShelfInitPayload({ kind: 'ebook', sha256: 'abc', l2: 'ja', byteSize: 10, addedAt: 5 }),
    ).toEqual({
      kind: 'ebook',
      sha256: 'abc',
      l2: 'ja',
      byteSize: 10,
      title: '',
      author: '',
      addedAt: 5,
    });
  });

  it('sends ocrMarkdown as null when there is no OCR text', () => {
    const payload = buildShelfCompletePayload({
      kind: 'image',
      mime: 'image/jpeg',
      total: 1,
      byteSize: 100,
      l2: 'zh',
      title: 'Page 1',
      addedAt: 7,
    });
    // `undefined` would be dropped by JSON.stringify and the server would store
    // no row value at all; `null` is the documented "no text".
    expect(payload.ocrMarkdown).toBeNull();
    expect(JSON.parse(JSON.stringify(payload))).toMatchObject({
      kind: 'image',
      mime: 'image/jpeg',
      total: 1,
      byteSize: 100,
      l2: 'zh',
      title: 'Page 1',
      author: '',
      ocrMarkdown: null,
      addedAt: 7,
    });
  });

  it('keeps a provided OCR markdown on the complete payload', () => {
    const payload = buildShelfCompletePayload({
      kind: 'image',
      mime: 'image/png',
      total: 1,
      byteSize: 100,
      l2: 'zh',
      ocrMarkdown: '# Title\n\nbody',
    });
    expect(payload.ocrMarkdown).toBe('# Title\n\nbody');
  });

  it('sends known PDF page counts, without clearing unknown counts', () => {
    expect(buildShelfCompletePayload({ kind: 'ebook', mime: 'application/pdf', total: 1, byteSize: 10, l2: 'es', pdfPageCount: 40 }).pdfPageCount).toBe(40);
    expect(buildShelfMetadataPayload({ kind: 'ebook', pdfPageCount: 40 })).toEqual({ kind: 'ebook', pdfPageCount: 40 });
    expect(buildShelfMetadataPayload({ kind: 'ebook' })).toEqual({ kind: 'ebook' });
    expect(buildShelfMetadataPayload({ kind: 'image', pdfPageCount: 40 })).toEqual({ kind: 'image' });
  });

  it('sends only the metadata fields that are changing', () => {
    expect(buildShelfMetadataPayload({ kind: 'ebook', lastOpenedAt: 42 })).toEqual({
      kind: 'ebook',
      lastOpenedAt: 42,
    });
    expect(buildShelfMetadataPayload({ kind: 'image', title: 'x', ocrMarkdown: 'y' })).toEqual({
      kind: 'image',
      title: 'x',
      ocrMarkdown: 'y',
    });
  });
});

describe('planShelfItems', () => {
  function item(id: string, byteSize: number, addedAt: number, l2 = 'ja'): ShelfPlanItem {
    return { id, name: `${id}.epub`, byteSize, addedAt, l2 };
  }

  it('uploads the newest items up to the limit and removes the rest', () => {
    const plan = planShelfItems(
      [item('a', 100, 1), item('b', 100, 2), item('c', 100, 3), item('d', 100, 4)],
      { limit: 3, maxBytes: 1000 },
    );
    expect(plan.upload.map((row) => row.id)).toEqual(['d', 'c', 'b']);
    expect(plan.remove).toEqual([
      { id: 'a', name: 'a.epub', byteSize: 100, l2: 'ja', reason: 'limit' },
    ]);
  });

  it('removes an over-cap item without letting it consume a slot', () => {
    const plan = planShelfItems(
      [item('big', 5000, 4), item('a', 100, 1), item('b', 100, 2)],
      { limit: 2, maxBytes: 1000 },
    );
    // The oversized item is a 'size' removal, and both small items still fit.
    expect(plan.remove).toEqual([
      { id: 'big', name: 'big.epub', byteSize: 5000, l2: 'ja', reason: 'size' },
    ]);
    expect(plan.upload.map((row) => row.id)).toEqual(['b', 'a']);
  });

  it('counts the limit per language, not globally', () => {
    const plan = planShelfItems(
      [
        item('ja1', 100, 1, 'ja'),
        item('ja2', 100, 2, 'ja'),
        item('ja3', 100, 3, 'ja'),
        item('zh1', 100, 4, 'zh'),
      ],
      { limit: 2, maxBytes: 1000 },
    );
    // Two Japanese books fill the Japanese pool; the Chinese one is judged
    // against its own language's two slots and is uploaded.
    expect(plan.upload.map((row) => row.id).sort()).toEqual(['ja2', 'ja3', 'zh1']);
    expect(plan.remove.map((row) => row.id)).toEqual(['ja1']);
  });

  it('treats untagged items as their own group', () => {
    const plan = planShelfItems([item('legacy', 100, 1, '')], { limit: 1, maxBytes: 1000 });
    expect(plan.upload).toEqual([{ id: 'legacy', name: 'legacy.epub', byteSize: 100, l2: '' }]);
  });

  it('has nothing to do for an empty shelf', () => {
    expect(planShelfItems([], { limit: 3, maxBytes: 1000 })).toEqual({ upload: [], remove: [] });
  });

  it('removes everything when the limit is zero', () => {
    const plan = planShelfItems([item('a', 100, 1)], { limit: 0, maxBytes: 1000 });
    expect(plan.upload).toEqual([]);
    expect(plan.remove[0]?.reason).toBe('limit');
  });
});

describe('display helpers', () => {
  it('formats sizes in the unit the copy states', () => {
    expect(formatSize(512 * 1024)).toBe('512 KB');
    expect(formatSize(2.5 * 1024 * 1024)).toBe('2.5 MB');
    expect(formatSize(12.3 * 1024 * 1024)).toBe('12 MB');
    // Never "0 KB" — an empty row would read as a bug.
    expect(formatSize(0)).toBe('1 KB');
  });

  it('states the cap in whole MB', () => {
    expect(maxSizeMb(32 * 1024 * 1024)).toBe(32);
    expect(maxSizeMb(2_000_000)).toBe(2);
  });

  it('groups rows by language, sorted', () => {
    const groups = groupByLanguage([
      { l2: 'zh', id: '1' },
      { l2: 'ja', id: '2' },
      { l2: 'zh', id: '3' },
    ]);
    expect(groups.map(([l2]) => l2)).toEqual(['ja', 'zh']);
    expect(groups[1]![1].map((row) => row.id)).toEqual(['1', '3']);
  });
});

it('sends bibliographic fields separately from the legacy title, without touching progress', () => {
  const fields = { fileName: 'scan.epub', bookTitle: 'A Novel', author: 'An Author', publicationYear: 1978 };
  expect(buildShelfCompletePayload({ ...fields, title: 'scan', kind: 'ebook', mime: 'application/epub+zip', total: 1, byteSize: 42, l2: 'en' })).toMatchObject(fields);
  expect(buildShelfMetadataPayload({ kind: 'ebook', ...fields })).toEqual({ kind: 'ebook', ...fields });
  expect(buildShelfMetadataPayload({ kind: 'ebook', lastOpenedAt: 123 })).toEqual({ kind: 'ebook', lastOpenedAt: 123 });
});
