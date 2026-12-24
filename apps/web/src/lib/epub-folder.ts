/**
 * Folder-EPUB support for the web reader.
 *
 * macOS/iOS exports (Calibre, Dropbox, Apple Books) sometimes ship an EPUB as
 * an extracted directory whose name ends in `.epub`. Browsers can't open
 * directories with the normal file input, so we read them via the
 * File System Entry API (drag-drop and `webkitdirectory` input), zip them
 * back into a real EPUB in memory, and feed the result through the same
 * pipeline as a normal .epub file.
 */

import JSZip from 'jszip';

/**
 * Zip entry options that make an archive reproducible.
 *
 * A book is keyed by the SHA-256 of its bytes (`parseAndStore`), and JSZip
 * stamps every entry with the current time by default — including the implicit
 * directory entries it adds for nested paths, which happen to be the only
 * difference from one import to the next. Without a fixed date (and without
 * those implicit entries) the same folder hashed differently each time, so
 * re-dropping it created a second copy instead of being recognised as "already
 * in library" — that is how one exported EPUB became two "images" cards.
 */
const REPRODUCIBLE_ENTRY = { date: new Date(0), createFolders: false } as const;

export interface EpubFolderFile {
  /** Path inside the EPUB zip (e.g. "META-INF/container.xml"). */
  path: string;
  file: File;
}

/** A dropped directory, flattened into zip paths plus its own name. */
export interface EpubFolderDrop {
  files: EpubFolderFile[];
  /**
   * The dropped directory's own name — the book's name.
   *
   * It cannot be recovered from the flattened paths: those are relative to the
   * dropped directory (so `mimetype` stays at the zip root), which is why the
   * name has to come from the entry itself.
   */
  folderName: string;
}

interface EntryLike {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
}

function readAllEntries(reader: FileSystemDirectoryReader): Promise<FileSystemEntry[]> {
  return new Promise((resolve, reject) => {
    const all: FileSystemEntry[] = [];
    const readBatch = () => {
      reader.readEntries((batch) => {
        if (batch.length === 0) {
          resolve(all);
          return;
        }
        all.push(...batch);
        readBatch();
      }, reject);
    };
    readBatch();
  });
}

function fileFromEntry(entry: FileSystemFileEntry): Promise<File> {
  return new Promise((resolve, reject) => entry.file(resolve, reject));
}

/** Recursively flatten a dragged directory entry into files + zip paths. */
export async function readDirectoryEntry(
  entry: FileSystemEntry,
  path = '',
): Promise<EpubFolderFile[]> {
  if (entry.isFile) {
    const file = await fileFromEntry(entry as FileSystemFileEntry);
    return [{ path: path || entry.name, file }];
  }
  if (entry.isDirectory) {
    const dir = entry as FileSystemDirectoryEntry;
    const children = await readAllEntries(dir.createReader());
    const nested = await Promise.all(
      children.map((child) =>
        readDirectoryEntry(child, path ? `${path}/${child.name}` : child.name),
      ),
    );
    return nested.flat();
  }
  return [];
}

/** Each top-level selection is a separate book source. Capture handles
 * synchronously during the drop event; defer directory traversal until that
 * particular book is prepared. Never combine package roots. */
export type CapturedBookDrop =
  | { kind: 'folder'; name: string; read: () => Promise<EpubFolderDrop> }
  | { kind: 'file'; name: string; size: number; read: () => Promise<File> };

export function captureBookDropItems(items: DataTransferItemList | DataTransferItem[]): CapturedBookDrop[] {
  const sources: CapturedBookDrop[] = [];
  for (const item of Array.from(items)) {
    const getEntry = (item as unknown as { webkitGetAsEntry?: () => FileSystemEntry | null }).webkitGetAsEntry;
    const entry = getEntry?.call(item);
    if (entry?.isDirectory) {
      const folderName = entry.name;
      sources.push({
        kind: 'folder', name: folderName,
        read: async () => ({ folderName, files: await readDirectoryEntry(entry) }),
      });
      continue;
    }
    const file = item.getAsFile?.();
    if (file) {
      sources.push({ kind: 'file', name: file.name, size: file.size, read: async () => file });
    } else if (entry?.isFile) {
      sources.push({ kind: 'file', name: entry.name, size: 0, read: () => fileFromEntry(entry as FileSystemFileEntry) });
    }
  }
  return sources;
}

/** Single-folder compatibility helper. Reject multi-root selections instead
 * of ever flattening one folder's files over another book's files. */
export async function folderFilesFromDrop(items: DataTransferItemList | DataTransferItem[]): Promise<EpubFolderDrop | null> {
  const sources = captureBookDropItems(items);
  if (sources.length !== 1) return null;
  const source = sources[0]!;
  if (source.kind === 'folder') {
    const dropped = await source.read();
    return dropped.files.length ? dropped : null;
  }
  const file = await source.read();
  return { folderName: 'book.epub', files: [{ path: source.name, file }] };
}

/**
 * Map a `webkitdirectory` input's FileList onto zip paths.
 *
 * Unlike a drop, `webkitRelativePath` DOES carry the selected folder, so those
 * paths include it (a `folderNameFromFiles(files)` call is then meaningful).
 */
export function folderFilesFromInput(files: FileList): EpubFolderFile[] {
  return Array.from(files).map((file) => {
    const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    return { path: rel, file };
  });
}

/**
 * Top-level folder name from the first entry's path.
 *
 * Only valid for paths that INCLUDE the folder (`folderFilesFromInput`, a
 * `.zip` archive listing). A drag-drop's paths are relative to the dropped
 * directory — use `EpubFolderDrop.folderName` there.
 */
export function folderNameFromFiles(files: EpubFolderFile[]): string {
  const first = files.find((f) => f.path.includes('/'))?.path.split('/')[0];
  return first || 'book.epub';
}

/** Zip a folder EPUB back into a real EPUB ArrayBuffer. */
export async function zipEpubFolder(files: EpubFolderFile[]): Promise<ArrayBuffer> {
  const zip = new JSZip();
  const sorted = [...files].sort((a, b) => {
    if (a.path === 'mimetype') return -1;
    if (b.path === 'mimetype') return 1;
    return a.path.localeCompare(b.path);
  });
  const paths = new Set<string>();
  for (const { path, file } of sorted) {
    if (paths.has(path)) throw new Error('Duplicate EPUB package path');
    paths.add(path);
    const data = await file.arrayBuffer();
    if (path === 'mimetype') {
      zip.file(path, data, { ...REPRODUCIBLE_ENTRY, compression: 'STORE' });
    } else {
      zip.file(path, data, REPRODUCIBLE_ENTRY);
    }
  }
  return zip.generateAsync({
    type: 'arraybuffer',
    compression: 'DEFLATE',
    mimeType: 'application/epub+zip',
  });
}

/**
 * Unwrap a `.epub.zip` / `.zip` archive that wraps an EPUB.
 *
 * Three common shapes are handled:
 * - the archive already IS an EPUB (container at root) — use the bytes as-is
 * - the archive contains a single inner `.epub` file — extract it
 * - the archive contains the EPUB's extracted folder — rezip it with the
 *   folder as root
 *
 * Returns null when the zip doesn't contain an EPUB.
 */
export async function unwrapEpubZip(
  file: File,
): Promise<{ data: ArrayBuffer; fileName: string } | null> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(await file.arrayBuffer());
  } catch {
    return null;
  }
  const entries = Object.values(zip.files).filter((f) => !f.dir);
  const baseName = file.name.replace(/\.epub\.zip$/i, '').replace(/\.zip$/i, '') + '.epub';

  // Already an EPUB archive (META-INF/container.xml at the zip root).
  if (zip.file('META-INF/container.xml')) {
    return { data: await file.arrayBuffer(), fileName: baseName };
  }

  // Zip wraps a single .epub file.
  const innerEpubs = entries.filter((f) => /\.epub$/i.test(f.name));
  if (innerEpubs.length === 1) {
    const epub = innerEpubs[0]!;
    return {
      data: await epub.async('arraybuffer'),
      fileName: epub.name.split('/').pop()!,
    };
  }

  // Zip contains the extracted EPUB folder (container.xml nested under a
  // top-level folder) — rezip with the folder stripped from every path.
  const containers = entries.filter((f) => /(^|\/)META-INF\/container\.xml$/i.test(f.name) && !f.name.startsWith('__MACOSX/'));
  if (containers.length > 1) return null; // ambiguous archive; never combine books
  const container = containers[0];
  if (container) {
    const prefix = container.name.replace(/META-INF\/container\.xml$/i, '');
    const rezip = new JSZip();
    for (const f of entries) {
      if (f.name.startsWith('__MACOSX/') || !f.name.startsWith(prefix)) continue;
      const rel = f.name.slice(prefix.length);
      if (!rel) continue;
      const data = await f.async('arraybuffer');
      if (rel === 'mimetype') {
        rezip.file(rel, data, { ...REPRODUCIBLE_ENTRY, compression: 'STORE' });
      } else {
        rezip.file(rel, data, REPRODUCIBLE_ENTRY);
      }
    }
    const data = await rezip.generateAsync({
      type: 'arraybuffer',
      compression: 'DEFLATE',
      mimeType: 'application/epub+zip',
    });
    return { data, fileName: baseName };
  }

  return null;
}
