/**
 * The reader shelf's decision logic, without any I/O (SPEC-130, mobile).
 *
 * Ported from `apps/web/src/lib/shelf-sync.ts` +
 * `apps/web/src/components/reader/shelf-first-enable-prompt.tsx`.
 *
 * Everything here is pure on purpose: which local items would be uploaded,
 * which would be removed and why, the exact size of a data URL, the 2 MiB
 * chunk arithmetic, and the JSON bodies the Flask shelf endpoints receive.
 * `lib/shelf-sync.ts` owns the network, `hooks/use-shelf.ts` owns the state,
 * and both build on this module — so the rules the first-enable dialog
 * promises are the same rules the upload path applies, and both are testable
 * without a device.
 */

import type { ShelfKind } from '@langplayer/shared';

/**
 * 2 MiB parts, not 4: the production gate in front of the Flask API answers
 * 413/502 to multipart bodies above roughly 2.4 MB (measured 2026-12-09), so a
 * 4 MiB part never reaches Flask. The server still accepts up to its own
 * `CHUNK_SIZE` (4 MiB).
 */
export const SHELF_CHUNK_BYTES = 2 * 1024 * 1024;

// ── Data URLs ────────────────────────────────────────────────────────────

const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Character code → 6-bit value, or -1 when the character is not base64.
 *  `-`/`_` are accepted too so a url-safe payload (which `atob` rejects) still
 *  decodes; nothing in the app sends one today, but a data URL that arrives
 *  url-safe must not silently become a corrupt image. */
const B64_LOOKUP: Int16Array = (() => {
  const table = new Int16Array(256).fill(-1);
  for (let i = 0; i < B64_ALPHABET.length; i++) table[B64_ALPHABET.charCodeAt(i)] = i;
  table['-'.charCodeAt(0)] = 62;
  table['_'.charCodeAt(0)] = 63;
  return table;
})();

/** Split a `data:` URL into its mime type and its base64 payload. A bare
 *  payload (no `data:` prefix) is accepted and defaults to `image/jpeg`, which
 *  is what the image reader's local copies are. */
export function parseDataUrl(dataUrl: string): { mime: string; base64: string } {
  const comma = dataUrl.indexOf(',');
  if (!dataUrl.startsWith('data:') || comma === -1) {
    return { mime: 'image/jpeg', base64: dataUrl };
  }
  const header = dataUrl.slice(5, comma);
  const mime = header.split(';')[0]?.trim() || 'image/jpeg';
  return { mime, base64: dataUrl.slice(comma + 1) };
}

/** Exact decoded byte length of a base64 string.
 *
 *  This is the number the shelf's size cap is compared against, so it must not
 *  be an estimate: web uses `Math.ceil(payload.length * 3 / 4)` over the whole
 *  data URL (header included), which overstates the size. Counting only the
 *  encoded characters (`=` padding carries no bits) gives the real byte count,
 *  so an image sitting exactly on the cap is judged correctly. */
export function base64ByteLength(base64: string): number {
  let encoded = 0;
  for (let i = 0; i < base64.length; i++) {
    if (B64_LOOKUP[base64.charCodeAt(i)]! !== -1) encoded += 1;
  }
  return Math.floor((encoded * 3) / 4);
}

/** Decode base64 to bytes. React Native has no dependable `atob`, and the
 *  upload body must be real bytes (the chunk endpoint reads the raw stream),
 *  so this is a plain decoder rather than a platform call. */
export function base64ToBytes(base64: string): Uint8Array {
  const out = new Uint8Array(base64ByteLength(base64));
  let written = 0;
  let buffer = 0;
  let bits = 0;
  for (let i = 0; i < base64.length; i++) {
    const value = B64_LOOKUP[base64.charCodeAt(i)]!;
    if (value === -1) continue;
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[written++] = (buffer >> bits) & 0xff;
      // Keep only the bits that still belong to the next byte, so the buffer
      // never overflows the 32-bit shift.
      buffer &= (1 << bits) - 1;
    }
  }
  return written === out.length ? out : out.subarray(0, written);
}

/** The bytes behind an image's data URL (what the shelf stores). */
export function dataUrlToBytes(dataUrl: string): Uint8Array {
  return base64ToBytes(parseDataUrl(dataUrl).base64);
}

/** The mime type a data URL declares (the upload's `mime` query/body value). */
export function dataUrlMime(dataUrl: string): string {
  return parseDataUrl(dataUrl).mime;
}

// ── Chunk arithmetic ─────────────────────────────────────────────────────

/** How many 2 MiB parts a file of `byteSize` bytes needs. Always at least 1:
 *  the store rejects `total < 1`. */
export function shelfChunkCount(byteSize: number, chunkBytes: number = SHELF_CHUNK_BYTES): number {
  return Math.max(1, Math.ceil(Math.max(0, byteSize) / chunkBytes));
}

/** The byte range `[start, end)` of part `index`. */
export function shelfChunkRange(
  index: number,
  byteSize: number,
  chunkBytes: number = SHELF_CHUNK_BYTES,
): { start: number; end: number } {
  const start = index * chunkBytes;
  return { start, end: Math.min(byteSize, start + chunkBytes) };
}

// ── Payload builders (the Flask shelf endpoints) ─────────────────────────

/** `POST /books/init` body. */
export interface ShelfInitPayload {
  kind: ShelfKind;
  sha256: string;
  l2: string;
  byteSize: number;
  title: string;
  author: string;
  addedAt: number;
}

export function buildShelfInitPayload(input: {
  kind: ShelfKind;
  sha256: string;
  l2: string;
  byteSize: number;
  title?: string;
  author?: string;
  addedAt?: number;
}): ShelfInitPayload {
  return {
    kind: input.kind,
    sha256: input.sha256,
    l2: input.l2,
    byteSize: input.byteSize,
    title: input.title ?? '',
    author: input.author ?? '',
    addedAt: input.addedAt ?? Date.now(),
  };
}

/** `POST /books/<sha256>/complete` body. */
export interface ShelfCompletePayload {
  fileName?: string;
  bookTitle?: string;
  publicationYear?: number;
  pdfPageCount?: number;
  kind: ShelfKind;
  mime: string;
  total: number;
  byteSize: number;
  l2: string;
  title: string;
  author: string;
  ocrMarkdown: string | null;
  addedAt: number;
}

export function buildShelfCompletePayload(input: {
  fileName?: string;
  bookTitle?: string;
  publicationYear?: number;
  pdfPageCount?: number;
  kind: ShelfKind;
  mime: string;
  total: number;
  byteSize: number;
  l2: string;
  title?: string;
  author?: string;
  ocrMarkdown?: string | null;
  addedAt?: number;
}): ShelfCompletePayload {
  return {
    kind: input.kind,
    mime: input.mime,
    total: input.total,
    byteSize: input.byteSize,
    l2: input.l2,
    title: input.title ?? '',
    author: input.author ?? '',
    // `null` (not undefined) is what the server reads as "no text"; an empty
    // string would be stored as an empty OCR result.
    ocrMarkdown: input.ocrMarkdown ?? null,
    ...(input.fileName ? { fileName: input.fileName } : {}),
    ...(input.bookTitle ? { bookTitle: input.bookTitle } : {}),
    ...(input.publicationYear ? { publicationYear: input.publicationYear } : {}),
    ...(input.kind === "ebook" && input.pdfPageCount ? { pdfPageCount: input.pdfPageCount } : {}),
    addedAt: input.addedAt ?? Date.now(),
  };
}

/** `PUT /books/<sha256>` body — only the fields actually being changed, so a
 *  title edit cannot blank the OCR text and vice versa. */
export interface ShelfMetadataPayload {
  fileName?: string;
  bookTitle?: string;
  publicationYear?: number;
  pdfPageCount?: number;
  kind: ShelfKind;
  title?: string;
  author?: string;
  ocrMarkdown?: string;
  lastOpenedAt?: number;
}

export function buildShelfMetadataPayload(input: {
  fileName?: string;
  bookTitle?: string;
  publicationYear?: number;
  pdfPageCount?: number;
  kind: ShelfKind;
  title?: string;
  author?: string;
  ocrMarkdown?: string;
  lastOpenedAt?: number;
}): ShelfMetadataPayload {
  const payload: ShelfMetadataPayload = { kind: input.kind };
  if (input.fileName) payload.fileName = input.fileName;
  if (input.bookTitle) payload.bookTitle = input.bookTitle;
  if (input.publicationYear) payload.publicationYear = input.publicationYear;
  if (input.kind === "ebook" && input.pdfPageCount) payload.pdfPageCount = input.pdfPageCount;
  if (input.title !== undefined) payload.title = input.title;
  if (input.author !== undefined) payload.author = input.author;
  if (input.ocrMarkdown !== undefined) payload.ocrMarkdown = input.ocrMarkdown;
  if (input.lastOpenedAt !== undefined) payload.lastOpenedAt = input.lastOpenedAt;
  return payload;
}

/** Query string for one chunk part (`index`, `total`, `kind`, `mime`). The
 *  endpoint reads these from the query, not from the raw body. */
export function shelfChunkQuery(input: {
  index: number;
  total: number;
  kind: ShelfKind;
  mime: string;
}): string {
  return new URLSearchParams({
    index: String(input.index),
    total: String(input.total),
    kind: input.kind,
    mime: input.mime,
  }).toString();
}

/** Query string for the list / url / delete endpoints. */
export function shelfKindQuery(kind: ShelfKind): string {
  return `?kind=${kind}`;
}

// ── First-enable planning (SPEC-130 § First enable) ──────────────────────

/** One row in the first-enable dialog's "will be uploaded" list. */
export interface ShelfCandidate {
  /** Stable key for the row (the local id). */
  id: string;
  name: string;
  /** Bytes, as the local record reports them. */
  byteSize: number;
  /** Grouping label — the language this item counts against. */
  l2: string;
}

/** One row in the "will be removed" list: a candidate plus its verdict. */
export interface ShelfRemoval extends ShelfCandidate {
  /** Which rule disqualified it: the per-language limit, or the byte cap. */
  reason: 'limit' | 'size';
}

/** An item the dialog may act on (a book or an image, as the caller sees it). */
export interface ShelfPlanItem {
  id: string;
  name: string;
  byteSize: number;
  /** Already resolved to a grouping key by the caller (normalized L2). */
  l2: string;
  /** Newest first wins the remaining slots. */
  addedAt: number;
}

export interface ShelfPlan {
  upload: ShelfCandidate[];
  remove: ShelfRemoval[];
}

/**
 * Apply the shelf rules: per language, the newest items that fit the byte cap
 * and the plan's count limit are uploaded; everything else is removed with the
 * reason that disqualified it.
 *
 * Order matters and matches web: the byte cap is checked first, so an
 * oversized item never consumes one of the language's slots.
 */
export function planShelfItems(
  items: ShelfPlanItem[],
  opts: { limit: number; maxBytes: number },
): ShelfPlan {
  const byLanguage = new Map<string, ShelfPlanItem[]>();
  for (const item of items) {
    const list = byLanguage.get(item.l2) ?? [];
    list.push(item);
    byLanguage.set(item.l2, list);
  }

  const upload: ShelfCandidate[] = [];
  const remove: ShelfRemoval[] = [];
  for (const [l2, group] of byLanguage) {
    // Most recently added first: the ones a user is most likely to keep.
    const ordered = [...group].sort((a, b) => b.addedAt - a.addedAt);
    let accepted = 0;
    for (const item of ordered) {
      const candidate: ShelfCandidate = {
        id: item.id,
        name: item.name,
        byteSize: item.byteSize,
        l2,
      };
      if (item.byteSize > opts.maxBytes) {
        remove.push({ ...candidate, reason: 'size' });
      } else if (accepted >= opts.limit) {
        remove.push({ ...candidate, reason: 'limit' });
      } else {
        accepted += 1;
        upload.push(candidate);
      }
    }
  }
  return { upload, remove };
}

/** Group rows by language for display, sorted by language code (web parity). */
export function groupByLanguage<T extends { l2: string }>(items: T[]): Array<[string, T[]]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const list = groups.get(item.l2) ?? [];
    list.push(item);
    groups.set(item.l2, list);
  }
  return [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

/** "12.3 MB" / "480 KB" — a row's size, in the unit the dialog's sentence uses. */
export function formatSize(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(mb >= 10 ? 0 : 1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** The byte cap stated in the copy, in whole MB. */
export function maxSizeMb(maxBytes: number): number {
  return Math.round(maxBytes / (1024 * 1024));
}
