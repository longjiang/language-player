import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import {
  folderFilesFromDrop,
  folderNameFromFiles,
  unwrapEpubZip,
  zipEpubFolder,
  type EpubFolderFile,
} from './epub-folder';

function file(name: string, content: string): EpubFolderFile {
  return { path: name, file: new File([content], name.split('/').pop()!) };
}

describe('folder EPUB zipping', () => {
  it('keeps mimetype as the first, stored zip entry', async () => {
    const files: EpubFolderFile[] = [
      file('Book.epub/text/ch1.xhtml', '<html><body><p>Hola</p></body></html>'),
      file('Book.epub/mimetype', 'application/epub+zip'),
      file('Book.epub/META-INF/container.xml', '<container/>'),
      file('Book.epub/content.opf', '<package/>'),
    ];
    const data = await zipEpubFolder(files);
    const zip = await JSZip.loadAsync(data);
    const names = Object.keys(zip.files).filter((n) => !n.endsWith('/'));
    expect(names).toContain('Book.epub/mimetype');
    await expect(zip.file('Book.epub/mimetype')!.async('string')).resolves.toBe('application/epub+zip');
    await expect(zip.file('Book.epub/text/ch1.xhtml')!.async('string')).resolves.toContain('Hola');
  });

  it('derives the top-level folder name', () => {
    const files = [
      file('My Book.epub/mimetype', 'application/epub+zip'),
      file('My Book.epub/META-INF/container.xml', '<container/>'),
    ];
    expect(folderNameFromFiles(files)).toBe('My Book.epub');
  });

  // A book is keyed by the SHA-256 of its bytes, so the same folder must zip to
  // the same bytes — otherwise re-importing it looks like a new book and the
  // shelf grows a duplicate (one exported EPUB became two "images" cards).
  it('zips the same folder to the same bytes, so a re-import dedupes', async () => {
    const build = () => [
      file('Book.epub/images/pic.jpg', 'jpeg-bytes'),
      file('Book.epub/mimetype', 'application/epub+zip'),
      file('Book.epub/META-INF/container.xml', '<container/>'),
      file('Book.epub/text/ch1.xhtml', '<html><body>hola</body></html>'),
    ];
    const first = new Uint8Array(await zipEpubFolder(build()));
    // Cross the zip format's 2-second timestamp granularity: without fixed entry
    // dates — and without JSZip's implicit folder entries, which also get "now" —
    // the two archives differ here, and the same folder imports as a second book.
    await new Promise((r) => setTimeout(r, 2200));
    const second = new Uint8Array(await zipEpubFolder(build()));

    expect(second.byteLength).toBe(first.byteLength);
    expect(second).toEqual(first);
  }, 15_000);
});

async function zipFile(name: string, entries: [string, string | Uint8Array][]): Promise<File> {
  const zip = new JSZip();
  for (const [path, content] of entries) zip.file(path, content);
  const data = await zip.generateAsync({ type: 'arraybuffer' });
  return new File([data], name);
}

describe('unwrapEpubZip', () => {
  it('keeps an archive that is already an EPUB and normalizes the name', async () => {
    const file = await zipFile('Book.epub.zip', [
      ['mimetype', 'application/epub+zip'],
      ['META-INF/container.xml', '<container/>'],
      ['content.opf', '<package/>'],
    ]);
    const out = await unwrapEpubZip(file);
    expect(out).not.toBeNull();
    expect(out!.fileName).toBe('Book.epub');
    const zip = await JSZip.loadAsync(out!.data);
    expect(zip.file('META-INF/container.xml')).toBeTruthy();
  });

  it('extracts a single inner .epub', async () => {
    const inner = new JSZip();
    inner.file('mimetype', 'application/epub+zip');
    inner.file('META-INF/container.xml', '<container/>');
    inner.file('content.opf', '<package/>');
    const innerData = await inner.generateAsync({ type: 'uint8array' });
    const file = await zipFile('book.zip', [['novel.epub', innerData]]);
    const out = await unwrapEpubZip(file);
    expect(out).not.toBeNull();
    expect(out!.fileName).toBe('novel.epub');
    const zip = await JSZip.loadAsync(out!.data);
    expect(zip.file('META-INF/container.xml')).toBeTruthy();
  });

  it('rezips an extracted EPUB folder with the folder stripped', async () => {
    const file = await zipFile('Book.epub.zip', [
      ['Book.epub/mimetype', 'application/epub+zip'],
      ['Book.epub/META-INF/container.xml', '<container/>'],
      ['Book.epub/content.opf', '<package/>'],
      ['Book.epub/OEBPS/ch1.xhtml', '<html/>'],
    ]);
    const out = await unwrapEpubZip(file);
    expect(out).not.toBeNull();
    expect(out!.fileName).toBe('Book.epub');
    const zip = await JSZip.loadAsync(out!.data);
    expect(zip.file('META-INF/container.xml')).toBeTruthy();
    expect(zip.file('OEBPS/ch1.xhtml')).toBeTruthy();
    expect(zip.file('Book.epub/mimetype')).toBeFalsy();
  });

  it('returns null for a zip without an EPUB', async () => {
    const file = await zipFile('archive.zip', [['readme.txt', 'hello']]);
    await expect(unwrapEpubZip(file)).resolves.toBeNull();
  });
});

// ── Drag-drop naming ──────────────────────────────────────────────────────
// Regression: the dropped directory's own name was derived from the first
// nested path segment, so an extracted EPUB folder whose tree starts with
// `images/` (a Calibre export — the real case: "2015 Santamarta - Eso no
// estaba en mi libro de Historia de España.epub", whose readdir order starts
// with images/) was imported as a book titled **"images"**.
function fileEntry(name: string, content = 'x'): FileSystemEntry {
  const file = new File([content], name);
  return {
    isFile: true,
    isDirectory: false,
    name,
    file: (ok: (f: File) => void) => ok(file),
  } as unknown as FileSystemEntry;
}

function dirEntry(name: string, children: FileSystemEntry[]): FileSystemEntry {
  let served = false;
  return {
    isFile: false,
    isDirectory: true,
    name,
    createReader: () => ({
      readEntries: (ok: (batch: FileSystemEntry[]) => void) => {
        // The real reader returns a batch at a time and an empty batch at EOF.
        if (served) return ok([]);
        served = true;
        return ok(children);
      },
    }),
  } as unknown as FileSystemEntry;
}

/** A DataTransferItem whose webkitGetAsEntry() returns the given entry. */
const droppedItem = (entry: FileSystemEntry) =>
  ({ webkitGetAsEntry: () => entry }) as unknown as DataTransferItem;

describe('folderFilesFromDrop', () => {
  it('names the book after the dropped folder, not its first subdirectory', async () => {
    const epubFolder = dirEntry('2015 Santamarta - Eso no estaba en mi libro de Historia de España.epub', [
      dirEntry('images', [fileEntry('cover.jpeg')]),
      dirEntry('META-INF', [fileEntry('container.xml', '<container/>')]),
      fileEntry('mimetype', 'application/epub+zip'),
      dirEntry('text', [fileEntry('ch1.xhtml', '<html/>')]),
    ]);

    const dropped = await folderFilesFromDrop([droppedItem(epubFolder)]);
    expect(dropped).not.toBeNull();
    expect(dropped!.folderName).toBe('2015 Santamarta - Eso no estaba en mi libro de Historia de España.epub');
    // Paths stay relative to the dropped directory, so the re-zipped EPUB keeps
    // `mimetype` at its root and is valid.
    expect(dropped!.files.map((f) => f.path).sort()).toEqual([
      'META-INF/container.xml',
      'images/cover.jpeg',
      'mimetype',
      'text/ch1.xhtml',
    ]);
  });

  it('falls back to a generic name when no directory was dropped', async () => {
    const dropped = await folderFilesFromDrop([droppedItem(fileEntry('novel.epub', 'zip'))]);
    expect(dropped!.folderName).toBe('book.epub');
  });

  it('returns null when the items carry no file-system entries', async () => {
    await expect(folderFilesFromDrop([{} as DataTransferItem])).resolves.toBeNull();
  });
});
