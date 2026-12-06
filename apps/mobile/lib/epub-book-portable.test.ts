import { describe, it, expect, vi } from 'vitest';

/**
 * SPEC-065 § Portable location — the web↔mobile resume mapping.
 *
 * These are the rules that decide where a reader lands after another device
 * synced: exact block when the text hash matches, chapter href when it does not,
 * percentage as the last resort. A wrong spine mapping silently opens the book in
 * the wrong place, so it is pinned here against a synthetic block stream.
 */

vi.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///documents/',
  cacheDirectory: 'file:///cache/',
  EncodingType: { Base64: 'base64' },
  getInfoAsync: async () => ({ exists: false }),
  makeDirectoryAsync: async () => {},
  readAsStringAsync: async () => '',
  writeAsStringAsync: async () => {},
  deleteAsync: async () => {},
  readDirectoryAsync: async () => [],
  copyAsync: async () => {},
  moveAsync: async () => {},
}));

vi.mock('expo-file-system', () => ({
  File: class {
    constructor(public uri: string) {}
    async arrayBuffer(): Promise<ArrayBuffer> {
      return new ArrayBuffer(0);
    }
  },
}));

vi.mock('@/lib/logger', () => ({
  log: () => {},
  logwarn: () => {},
  logerr: () => {},
}));

import { hashBlockText, type PortableEpubLocation } from '@langplayer/utils';
import { createPortableLocationCodec } from './epub-portable-codec';
import type { BookLocation } from './epub-book';
import type { ContentBlock } from './parse-markdown';

/**
 * Three spine items, the middle one converting to zero blocks (a cover-only
 * page), which is where a naive "spine size" mapping would put every later
 * position one spine too far.
 */
const blocks: ContentBlock[] = [
  { kind: 'text', type: 'paragraph', text: '第一章', formats: [], spineIndex: 0, startsNewSpine: true },
  { kind: 'text', type: 'paragraph', text: '段落二', formats: [], spineIndex: 0 },
  { kind: 'text', type: 'paragraph', text: '段落三', formats: [], spineIndex: 0 },
  { kind: 'text', type: 'paragraph', text: '第二章', formats: [], spineIndex: 2, startsNewSpine: true },
  { kind: 'text', type: 'paragraph', text: '段落五', formats: [], spineIndex: 2 },
];
const spineStarts = [0, 3, 3];
const blockSpine = [0, 0, 0, 2, 2];
const spineHrefs = ['text1.xhtml', 'empty.xhtml', 'text2.xhtml'];
const prefixChars = [0, 3, 6, 9, 12];
const totalChars = 15;

const chapterLabels = [
  { blockIndex: 0, label: '第一章' },
  { blockIndex: 3, label: '第二章' },
];

const codec = createPortableLocationCodec({
  fileName: 'fixture.epub',
  blocks,
  spineStarts,
  blockSpine,
  spineHrefs,
  chapterLabels,
  prefixChars,
  totalChars,
  resolveHrefSync: (href) => {
    if (href === 'text1.xhtml') return { blockIndex: 0, offset: 0 };
    if (href === 'text2.xhtml') return { blockIndex: 3, offset: 0 };
    return null;
  },
});

describe('portable EPUB location codec', () => {
  it('converts a whole-book location into the portable shape', () => {
    const loc: BookLocation = { blockIndex: 4, offset: 1 };
    expect(codec.toPortableLocation(loc)).toEqual({
      formatVersion: 1,
      spineIndex: 2,
      blockIndex: 1, // index within spine 2 (which starts at global block 3)
      offset: 1,
      chapterHref: 'text2.xhtml',
      chapterLabel: '第二章',
      blockTextHash: hashBlockText('段落五'),
    });
  });

  it('round-trips a location', () => {
    const loc: BookLocation = { blockIndex: 4, offset: 1 };
    expect(codec.resolvePortableLocation(codec.toPortableLocation(loc))).toEqual(loc);
  });

  it('never maps a block onto an empty spine item', () => {
    // Global block 3 belongs to spine 2, and spine 1 has no blocks at all.
    expect(codec.toPortableLocation({ blockIndex: 3, offset: 0 }).spineIndex).toBe(2);
    // A payload claiming spine 1 is rejected (that spine cannot contain it).
    const bogus: PortableEpubLocation = {
      formatVersion: 1,
      spineIndex: 1,
      blockIndex: 0,
      offset: 0,
      chapterHref: null,
      chapterLabel: null,
      blockTextHash: null,
    };
    expect(codec.resolvePortableLocation(bogus)).toBeNull();
  });

  it('falls back to the chapter href when the block text hash drifted', () => {
    const portable: PortableEpubLocation = {
      formatVersion: 1,
      spineIndex: 2,
      blockIndex: 1,
      offset: 0,
      chapterHref: 'text2.xhtml',
      chapterLabel: '第二章',
      blockTextHash: 'deadbeef', // a different parser produced different text
    };
    expect(codec.resolvePortableLocation(portable)).toEqual({ blockIndex: 3, offset: 0 });
  });

  it('accepts an exact block when the payload carries no hash', () => {
    const portable: PortableEpubLocation = {
      formatVersion: 1,
      spineIndex: 0,
      blockIndex: 2,
      offset: 0,
      chapterHref: null,
      chapterLabel: null,
      blockTextHash: null,
    };
    expect(codec.resolvePortableLocation(portable)).toEqual({ blockIndex: 2, offset: 0 });
  });

  it('uses progress over prefixChars as the last resort', () => {
    const portable: PortableEpubLocation = {
      // Unknown version: neither the exact block nor the href can be trusted.
      formatVersion: 1 as unknown as 1,
      spineIndex: 99,
      blockIndex: 99,
      offset: 0,
      chapterHref: 'chapter-that-does-not-exist.xhtml',
      chapterLabel: null,
      blockTextHash: null,
    };
    // 0.8 * 15 chars = 12 → the block starting at char 12 is index 4.
    expect(codec.resolvePortableLocation(portable, 0.8)).toEqual({ blockIndex: 4, offset: 0 });
    expect(codec.resolvePortableLocation(portable, 0)).toEqual({ blockIndex: 0, offset: 0 });
  });

  it('returns null when nothing can be resolved', () => {
    expect(codec.resolvePortableLocation(null)).toBeNull();
    expect(codec.resolvePortableLocation(undefined)).toBeNull();
    expect(codec.resolvePortableLocation({
      formatVersion: 1,
      spineIndex: 9,
      blockIndex: 9,
      offset: 0,
      chapterHref: null,
      chapterLabel: null,
      blockTextHash: null,
    })).toBeNull();
  });

  it('clamps an offset past the end of the block', () => {
    const portable: PortableEpubLocation = {
      formatVersion: 1,
      spineIndex: 0,
      blockIndex: 0,
      offset: 999,
      chapterHref: null,
      chapterLabel: null,
      blockTextHash: hashBlockText('第一章'),
    };
    expect(codec.resolvePortableLocation(portable)).toEqual({ blockIndex: 0, offset: 3 });
  });

  it('clamps an out-of-range block index when converting', () => {
    const portable = codec.toPortableLocation({ blockIndex: 999, offset: 0 });
    expect(portable.spineIndex).toBe(2);
    expect(portable.blockIndex).toBe(1); // last block (global 4) − spine start 3
  });
});

describe('hashBlockText', () => {
  it('is stable and normalizes whitespace, so parser line-wrapping does not drift', () => {
    expect(hashBlockText('hello world')).toBe(hashBlockText('  hello\n  world  '));
    expect(hashBlockText('hello world')).not.toBe(hashBlockText('hello worlds'));
  });

  it('produces 8 lowercase hex chars', () => {
    expect(hashBlockText('坊っちゃん')).toMatch(/^[0-9a-f]{8}$/);
  });
});
