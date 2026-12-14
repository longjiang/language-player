/**
 * Repairing the names the old folder-EPUB import produced (ARCH-013 § Uploads).
 *
 * A dropped extracted folder was named after its first nested path segment, so a
 * Calibre export whose tree starts with `images/` was stored as `images.epub`.
 * The folder name is gone, but the EPUB's own `<dc:title>` is inside the record —
 * that is what the repair renames from.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import {
  bookNameFromTitle,
  isStructuralBookName,
  readOpfTitle,
  repairBookNames,
} from './epub-name-repair';
import type { EpubSummary } from './epub-store';

vi.mock('@/lib/epub-store', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/epub-store')>();
  return {
    ...actual,
    loadEpub: vi.fn(),
    updateEpubMeta: vi.fn(async () => undefined),
  };
});

// The repair also keeps the account's copy in step (cloud cards show the row's
// title). The request itself is another test's business.
const { updateShelfMetadataMock } = vi.hoisted(() => ({
  updateShelfMetadataMock: vi.fn(async () => ({ item: {} })),
}));
vi.mock('@/lib/shelf-sync', () => ({ updateShelfMetadata: updateShelfMetadataMock }));

const { loadEpub, updateEpubMeta } = await import('@/lib/epub-store');
const mockedLoadEpub = vi.mocked(loadEpub);
const mockedUpdateEpubMeta = vi.mocked(updateEpubMeta);

function summary(over: Partial<EpubSummary> = {}): EpubSummary {
  return {
    id: 'a'.repeat(64),
    fileName: 'images.epub',
    fileSize: 1024,
    format: 'epub',
    language: 'es',
    coverUrl: null,
    lastLocation: null,
    locationFormatVersion: 1,
    lastChapterHref: null,
    lastChapterTitle: null,
    lastAnchor: null,
    lastAnchorOffset: 0,
    totalChars: 0,
    readChars: 0,
    lastReadAt: 1,
    addedAt: 1,
    ...over,
  };
}

/** A minimal EPUB whose OPF carries `title` (omitted when undefined). */
async function epubZip(title?: string): Promise<ArrayBuffer> {
  const zip = new JSZip();
  zip.file('mimetype', 'application/epub+zip');
  zip.file(
    'META-INF/container.xml',
    '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>',
  );
  zip.file(
    'OEBPS/content.opf',
    `<package version="2.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">${
      title === undefined ? '' : `<dc:title>${title}</dc:title>`
    }</metadata></package>`,
  );
  return zip.generateAsync({ type: 'arraybuffer' });
}

function stored(id: string, data: ArrayBuffer, fileName = 'images.epub') {
  return {
    id,
    data,
    meta: summary({ id, fileName }).valueOf() as EpubSummary,
  };
}

beforeEach(() => {
  mockedLoadEpub.mockReset();
  mockedUpdateEpubMeta.mockClear();
  updateShelfMetadataMock.mockClear();
});

describe('isStructuralBookName', () => {
  it('flags the directory names a folder import could have produced', () => {
    for (const name of ['images.epub', 'META-INF.epub', 'text.epub', 'OEBPS', 'images']) {
      expect(isStructuralBookName(name)).toBe(true);
    }
  });

  it('leaves real book names alone', () => {
    for (const name of [
      '1864 Gustavo Adolfo Bécquer - Leyendas.epub',
      'images through history.epub',
      '22.jpg.epub',
      '',
    ]) {
      expect(isStructuralBookName(name)).toBe(false);
    }
  });
});

describe('bookNameFromTitle', () => {
  it('builds a usable file name', () => {
    expect(bookNameFromTitle('Eso NO ESTABA en mi LIBRO de HISTORIA')).toBe(
      'Eso NO ESTABA en mi LIBRO de HISTORIA.epub',
    );
    expect(bookNameFromTitle('A/B: C?')).toBe('A B C.epub');
    expect(bookNameFromTitle('Already.epub')).toBe('Already.epub');
    expect(bookNameFromTitle('   ')).toBeNull();
    expect(bookNameFromTitle('x'.repeat(300))!.length).toBeLessThanOrEqual(125);
  });
});

describe('readOpfTitle', () => {
  it("reads the package document's dc:title", async () => {
    await expect(readOpfTitle(await epubZip('El Quijote &amp; más'))).resolves.toBe(
      'El Quijote & más',
    );
  });

  it('returns null when the archive has no title', async () => {
    await expect(readOpfTitle(await epubZip())).resolves.toBeNull();
  });
});

describe('repairBookNames', () => {
  it('renames a structural name from the book\'s own title, and persists it', async () => {
    const book = summary();
    mockedLoadEpub.mockResolvedValue(
      stored(book.id, await epubZip('Eso NO ESTABA en mi LIBRO de HISTORIA')) as never,
    );

    const [fixed] = await repairBookNames([book]);

    expect(fixed!.fileName).toBe('Eso NO ESTABA en mi LIBRO de HISTORIA.epub');
    expect(mockedUpdateEpubMeta).toHaveBeenCalledWith(book.id, {
      fileName: 'Eso NO ESTABA en mi LIBRO de HISTORIA.epub',
    });
    // Other devices render the shelf row's title, so it is renamed too.
    expect(updateShelfMetadataMock).toHaveBeenCalledWith(book.id, 'ebook', {
      title: 'Eso NO ESTABA en mi LIBRO de HISTORIA',
    });
  });

  it('does not touch a book with a real name (no record read at all)', async () => {
    const book = summary({ fileName: '1864 Gustavo Adolfo Bécquer - Leyendas.epub' });
    const out = await repairBookNames([book]);
    expect(out[0]!.fileName).toBe(book.fileName);
    expect(mockedLoadEpub).not.toHaveBeenCalled();
  });

  it('leaves the name when the record is gone or has no title', async () => {
    const gone = summary({ id: 'b'.repeat(64) });
    mockedLoadEpub.mockResolvedValueOnce(null);
    const [stillGone] = await repairBookNames([gone]);
    expect(stillGone!.fileName).toBe('images.epub');

    const titleless = summary({ id: 'c'.repeat(64) });
    mockedLoadEpub.mockResolvedValueOnce(stored(titleless.id, await epubZip()) as never);
    const [stillTitleless] = await repairBookNames([titleless]);
    expect(stillTitleless!.fileName).toBe('images.epub');
    expect(mockedUpdateEpubMeta).not.toHaveBeenCalled();
  });

  it('survives an unreadable record (the book still opens)', async () => {
    mockedLoadEpub.mockRejectedValue(new Error('NotReadableError'));
    const [book] = await repairBookNames([summary()]);
    expect(book!.fileName).toBe('images.epub');
  });
});
