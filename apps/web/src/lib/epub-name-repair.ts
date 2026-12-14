/**
 * Repair book names that the old folder-EPUB import produced (ARCH-013 § Uploads).
 *
 * Before the fix, dropping an extracted folder named the book after the **first
 * nested path segment**, because the dropped paths are relative to the directory
 * (that is what keeps `mimetype` at the zip root). A Calibre export whose tree
 * starts with `images/` was therefore imported as `images.epub` — and that wrong
 * name is all the record kept, so the real folder name is gone.
 *
 * What survives inside the record is the book itself: its OPF `<dc:title>`. So a
 * record whose name is one of these structural tokens is renamed from its own
 * title, once, on the next load — repairing a library without asking the reader
 * to re-import tens of megabytes. Everything here is best-effort and bounded: a
 * record that cannot be read or parsed keeps the name it has (the book still
 * opens), and the shelf is never held up (ADR-0063's lesson for the parse path).
 */

import JSZip from 'jszip';
import type { EpubSummary } from '@/lib/epub-store';
import { loadEpub, updateEpubMeta } from '@/lib/epub-store';
import { isPdfRecord } from '@/lib/epub-progress-merge';
import { epubLog } from '@/lib/epub-log';
import { withTimeout } from '@/lib/async-utils';
import { updateShelfMetadata } from '@/lib/shelf-sync';

/**
 * Directory names a folder EPUB's tree commonly starts with. A book named after
 * one of these has the bug; nothing else is touched.
 */
const STRUCTURAL_NAMES = new Set([
  'images',
  'image',
  'img',
  'meta-inf',
  'text',
  'oebps',
  'ops',
  'oebps-images',
  'styles',
  'style',
  'xhtml',
  'content',
  'graphics',
  'fonts',
]);

/** How long one record's repair may take before the name is left alone. */
export const NAME_REPAIR_TIMEOUT_MS = 5000;

/** The name without its extension, lowercased — '' when there is no name. */
function stem(fileName: string | null | undefined): string {
  return (fileName ?? '').replace(/\.(epub|pdf)$/i, '').trim().toLowerCase();
}

/** True when the stored name is a structural folder token, not a book name. */
export function isStructuralBookName(fileName: string | null | undefined): boolean {
  const name = stem(fileName);
  return name !== '' && STRUCTURAL_NAMES.has(name);
}

/** A file name built from a book title (`/`, `:` … removed; `.epub` appended). */
export function bookNameFromTitle(title: string): string | null {
  const cleaned = title
    .replace(/[\u0000-\u001f\\/:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.]+|[\s.]+$/g, '')
    .slice(0, 120)
    .trim();
  if (!cleaned) return null;
  return /\.(epub|pdf)$/i.test(cleaned) ? cleaned : `${cleaned}.epub`;
}

/** Decode the handful of XML entities a title realistically contains. */
function decodeEntities(value: string): string {
  return value
    .replace(/<[^>]*>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

/**
 * The book's own title from its OPF package document, or null when the archive
 * has none. Uses `META-INF/container.xml` when present, else the first `.opf`.
 */
export async function readOpfTitle(data: ArrayBuffer): Promise<string | null> {
  const zip = await JSZip.loadAsync(data);
  let opfPath: string | null = null;
  const container = zip.file('META-INF/container.xml');
  if (container) {
    const xml = await container.async('string');
    opfPath = /full-path\s*=\s*"([^"]+)"/i.exec(xml)?.[1] ?? null;
  }
  if (!opfPath) {
    opfPath = Object.keys(zip.files).find((name) => /\.opf$/i.test(name)) ?? null;
  }
  if (!opfPath) return null;
  const opf = zip.file(opfPath);
  if (!opf) return null;
  const xml = await opf.async('string');
  const match =
    /<dc:title[^>]*>([\s\S]*?)<\/dc:title>/i.exec(xml) ??
    // EPUB 2 packages sometimes use the `opf:` prefix.
    /<opf:title[^>]*>([\s\S]*?)<\/opf:title>/i.exec(xml);
  if (!match) return null;
  const title = decodeEntities(match[1]!).trim();
  return title || null;
}

/**
 * Rename one stored book from its OPF title when its name is a structural token.
 * Returns the summary to display (unchanged when nothing was repaired).
 */
async function repairOne(book: EpubSummary): Promise<EpubSummary> {
  const stored = await loadEpub(book.id);
  if (!stored || isPdfRecord(stored)) return book;
  const title = await readOpfTitle(stored.data);
  if (!title) return book;
  const fileName = bookNameFromTitle(title);
  if (!fileName || fileName === book.fileName) return book;
  await updateEpubMeta(book.id, { fileName });
  epubLog(`name repair: "${book.fileName}" → "${fileName}" (from the book's own title)`);
  await retitleShelfRow(book.id, title);
  return { ...book, fileName };
}

/**
 * Keep the account's copy consistent: other devices render the shelf row's
 * title on their cloud card. A book that was never uploaded has no row and the
 * request answers 404 (`PUT /books/<sha>` does not upsert), which simply means
 * there is nothing to rename.
 */
async function retitleShelfRow(sha256: string, title: string): Promise<void> {
  try {
    await updateShelfMetadata(sha256, 'ebook', { title });
    epubLog(`name repair: retitled the shelf row for ${sha256.slice(0, 12)}`);
  } catch {
    /* local-only book (404) or signed out (401): nothing to rename remotely */
  }
}

/**
 * Repair every structurally-named book in the list. Best-effort: a failure or a
 * timeout leaves that book's name alone, and the caller gets the list back with
 * whatever could be repaired.
 */
export async function repairBookNames(books: EpubSummary[]): Promise<EpubSummary[]> {
  if (!books.some((book) => isStructuralBookName(book.fileName))) return books;
  const out: EpubSummary[] = [];
  for (const book of books) {
    if (!isStructuralBookName(book.fileName)) {
      out.push(book);
      continue;
    }
    try {
      out.push(
        await withTimeout(repairOne(book), NAME_REPAIR_TIMEOUT_MS, `repair name ${book.id.slice(0, 12)}`),
      );
    } catch {
      // Unreadable record, unparsable archive, or a slow one: keep the name.
      out.push(book);
    }
  }
  return out;
}
