/**
 * Portable EPUB reading position (SPEC-065).
 *
 * Web and mobile model a book differently: web's epubjs-derived block stream
 * carries `{ spineIndex, blockIndex, offset }`, mobile's carries
 * `{ blockIndex, offset }` across the whole book. A position saved on one device
 * is resolved on the other through this shape, in this order:
 *
 *   1. exact block, when `formatVersion` matches and `blockTextHash` agrees;
 *   2. `chapterHref`, resolved with the reader's own href resolution;
 *   3. `progress` (0–1), mapped to the nearest block.
 *
 * Pure helpers only — no React, no platform imports, so both apps share them.
 */

export const PORTABLE_LOCATION_FORMAT_VERSION = 1;

export interface PortableEpubLocation {
  formatVersion: 1;
  /** One-based PDF resume point. EPUBs omit this field. */
  pdfPage?: number;
  /** Spine item index (web-native; mobile derives it from its block stream). */
  spineIndex: number;
  /** Block index within that spine item. */
  blockIndex: number;
  /** Character offset within the block. */
  offset: number;
  /** Canonical zip-relative chapter href, fragment kept. */
  chapterHref: string | null;
  /** Nearest preceding TOC label, for UI before the book is opened. */
  chapterLabel: string | null;
  /** Short non-cryptographic hash of the block text, for drift detection. */
  blockTextHash: string | null;
}

export function pdfLocation(page: number): PortableEpubLocation {
  return {
    formatVersion: 1, pdfPage: page, spineIndex: 0, blockIndex: 0, offset: 0,
    chapterHref: null, chapterLabel: null, blockTextHash: null,
  };
}

export function pdfResumePage(location: PortableEpubLocation | null): number | undefined {
  const page = location?.pdfPage;
  return typeof page === 'number' && Number.isSafeInteger(page) && page > 0 ? page : undefined;
}

/**
 * FNV-1a (32-bit) over normalized block text, as 8 hex characters.
 *
 * Not cryptographic: it exists to notice that the block at a saved index is now
 * a different block (a re-exported book, a different parser), which is what the
 * resolution chain needs. A 32-bit space is enough because it only ever compares
 * one candidate block per read.
 */
export function hashBlockText(text: string | null | undefined): string {
  const normalized = (text ?? '').replace(/\s+/g, ' ').trim();
  let hash = 0x811c9dc5;
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i);
    // 32-bit FNV prime multiply, done with shifts to stay in int32 range.
    hash = (hash + (hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24)) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/** A 0–1 fraction, clamped; 0 when the total is unknown. */
export function progressFraction(readChars: number, totalChars: number): number {
  const total = Number(totalChars) || 0;
  const read = Number(readChars) || 0;
  if (total <= 0) return 0;
  return Math.max(0, Math.min(1, read / total));
}

/** Block index at a 0–1 fraction, given the character start offset of each block. */
export function blockIndexAtProgress(starts: number[], fraction: number): number {
  if (!starts.length) return 0;
  if (starts.length === 1) return 0;
  const total = starts[starts.length - 1] ?? 0;
  const target = Math.max(0, Math.min(1, fraction)) * total;
  for (let i = starts.length - 1; i >= 0; i--) {
    if ((starts[i] ?? 0) <= target) return i;
  }
  return 0;
}

/**
 * Whether a stored position is plausibly the same place in this copy of the
 * book: same format version and the block text still hashes the same.
 */
export function portableLocationMatches(
  portable: PortableEpubLocation | null | undefined,
  blockText: string | null | undefined,
): boolean {
  if (!portable) return false;
  if (portable.formatVersion !== PORTABLE_LOCATION_FORMAT_VERSION) return false;
  if (!portable.blockTextHash) return true;
  return portable.blockTextHash === hashBlockText(blockText);
}
