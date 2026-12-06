/**
 * SPEC-065 portable-location codec for the mobile book model.
 *
 * The portable location shape itself — and the FNV-1a `hashBlockText` — are
 * shared with web and live in `packages/utils/src/epub-location.ts`, so a
 * position written by either app is readable by the other. This module adds only
 * what is mobile-specific: turning the mobile whole-book `BookLocation` into that
 * shape (the spine↔block mapping) and resolving it back, in the spec's fallback
 * order:
 *
 *   1. exact spine/block, when `blockTextHash` still agrees;
 *   2. `chapterHref`, resolved by the reader's own href resolution;
 *   3. `progress` (0–1) mapped to the nearest block via `prefixChars`.
 *
 * Kept as a standalone pure factory (not inline in `openEpubBook`) so these rules
 * can be unit-tested against a synthetic block stream — a wrong
 * `spineStarts`/`blockSpine` mapping silently resumes a reader in the wrong place,
 * which no type check would catch.
 */

import {
  PORTABLE_LOCATION_FORMAT_VERSION,
  hashBlockText,
  portableLocationMatches,
  type PortableEpubLocation,
} from '@langplayer/utils';
import type { BookLocation } from '@/lib/epub-book';
import type { ContentBlock } from '@/lib/parse-markdown';
import { log } from '@/lib/logger';

/** The bits of the open-book model the codec needs. */
export interface PortableLocationSupport {
  fileName: string;
  blocks: ContentBlock[];
  /** Global block index where each spine item's blocks begin. */
  spineStarts: number[];
  /** Spine index for every global block (parallel to `blocks`). */
  blockSpine: number[];
  /** Canonical zip-relative href per spine item. */
  spineHrefs: string[];
  /** Chapter label start positions (sorted by block index). */
  chapterLabels: { blockIndex: number; label: string }[];
  /** Prefix character sums — chars read before each block. */
  prefixChars: number[];
  totalChars: number;
  /** Resolve a chapter href to a location (the model's href resolver). */
  resolveHrefSync: (href: string) => BookLocation | null;
}

export interface PortableLocationCodec {
  toPortableLocation: (location: BookLocation) => PortableEpubLocation;
  resolvePortableLocation: (
    portable: PortableEpubLocation | null | undefined,
    progress?: number | null,
  ) => BookLocation | null;
}

/** Build the portable-location codec over one book's block stream. */
export function createPortableLocationCodec(input: PortableLocationSupport): PortableLocationCodec {
  const {
    fileName, blocks, spineStarts, blockSpine, spineHrefs, chapterLabels, prefixChars, totalChars,
    resolveHrefSync,
  } = input;

  /** Text of a block, when it has any (image/hr blocks have none). */
  const blockText = (index: number): string | null => {
    const b = blocks[index];
    if (!b) return null;
    const text = (b as { text?: unknown }).text;
    return typeof text === 'string' ? text : null;
  };

  /** Nearest preceding TOC label — lets a resume land in the right chapter even
   *  when the exact block drifted, and labels the shelf before the book opens. */
  const nearestChapterLabel = (blockIndex: number): string | null => {
    let label: string | null = null;
    for (const m of chapterLabels) {
      if (m.blockIndex <= blockIndex) label = m.label;
      else break;
    }
    return label;
  };

  const toPortableLocation = (location: BookLocation): PortableEpubLocation => {
    const clamped = Math.max(0, Math.min(location.blockIndex, blocks.length - 1));
    const spineIndex = blockSpine[clamped] ?? 0;
    const spineStart = spineStarts[spineIndex] ?? 0;
    const text = blockText(clamped);
    const offset = Math.max(0, Math.min(location.offset ?? 0, text?.length ?? 0));
    return {
      formatVersion: PORTABLE_LOCATION_FORMAT_VERSION,
      spineIndex,
      blockIndex: Math.max(0, clamped - spineStart),
      offset,
      chapterHref: spineHrefs[spineIndex] ?? null,
      chapterLabel: nearestChapterLabel(clamped),
      blockTextHash: text ? hashBlockText(text) : null,
    };
  };

  const resolvePortableLocation = (
    portable: PortableEpubLocation | null | undefined,
    progress?: number | null,
  ): BookLocation | null => {
    if (!portable || typeof portable !== 'object') return null;

    // 1. Exact spine/block, accepted only when the block text still hashes the
    //    same (a re-exported book or a different parser changes the stream).
    if (portable.formatVersion === PORTABLE_LOCATION_FORMAT_VERSION) {
      const start = spineStarts[portable.spineIndex];
      if (typeof start === 'number') {
        const index = start + Math.max(0, portable.blockIndex | 0);
        if (index >= 0 && index < blocks.length && blockSpine[index] === portable.spineIndex) {
          const text = blockText(index);
          if (portableLocationMatches(portable, text)) {
            const offset = text ? Math.max(0, Math.min(portable.offset | 0, text.length)) : 0;
            return { blockIndex: index, offset };
          }
          log(`[LP Mobile] 📖 portable location drifted in "${fileName}" (spine ${portable.spineIndex} block ${portable.blockIndex}) — falling back`);
        }
      }
    }

    // 2. The chapter document the location pointed at.
    if (portable.chapterHref) {
      const resolved = resolveHrefSync(portable.chapterHref);
      if (resolved) return resolved;
    }

    // 3. Percentage through the book (parser drift between web and mobile). Scanned
    //    against the book's real character total rather than the shared
    //    `blockIndexAtProgress`, whose `starts` total excludes the last block.
    if (typeof progress === 'number' && Number.isFinite(progress) && totalChars > 0) {
      const target = Math.max(0, Math.min(1, progress)) * totalChars;
      let best = 0;
      for (let i = 0; i < prefixChars.length; i++) {
        if (prefixChars[i]! <= target) best = i;
        else break;
      }
      return { blockIndex: best, offset: 0 };
    }
    return null;
  };

  return { toPortableLocation, resolvePortableLocation };
}
