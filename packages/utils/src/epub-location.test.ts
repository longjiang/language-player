import { describe, expect, it } from 'vitest';
import {
  blockIndexAtProgress,
  hashBlockText,
  portableLocationMatches,
  progressFraction,
  type PortableEpubLocation,
} from './epub-location';
import { getSyncEntityDef, validateSyncPayload } from './sync-entities';

describe('hashBlockText', () => {
  it('is stable and ignores whitespace differences that do not change the text', () => {
    expect(hashBlockText('the quick brown fox')).toBe(hashBlockText('the   quick\nbrown\tfox'));
  });

  it('distinguishes different blocks', () => {
    expect(hashBlockText('chapter one')).not.toBe(hashBlockText('chapter two'));
  });

  it('is 8 hex characters and handles empty input', () => {
    expect(hashBlockText('')).toMatch(/^[0-9a-f]{8}$/);
    expect(hashBlockText(null)).toMatch(/^[0-9a-f]{8}$/);
  });
});

describe('progressFraction', () => {
  it('clamps and handles an unknown total', () => {
    expect(progressFraction(50, 100)).toBe(0.5);
    expect(progressFraction(500, 100)).toBe(1);
    expect(progressFraction(-5, 100)).toBe(0);
    expect(progressFraction(10, 0)).toBe(0);
  });
});

describe('blockIndexAtProgress', () => {
  const starts = [0, 100, 250, 900];

  it('picks the block containing the target offset', () => {
    expect(blockIndexAtProgress(starts, 0)).toBe(0);
    expect(blockIndexAtProgress(starts, 0.2)).toBe(1); // 180 chars -> block 1
    expect(blockIndexAtProgress(starts, 0.5)).toBe(2); // 450 chars -> block 2
    expect(blockIndexAtProgress(starts, 1)).toBe(3);
  });

  it('handles a one-block book and an empty index', () => {
    expect(blockIndexAtProgress([0], 0.9)).toBe(0);
    expect(blockIndexAtProgress([], 0.5)).toBe(0);
  });
});

describe('portableLocationMatches', () => {
  const base: PortableEpubLocation = {
    formatVersion: 1,
    spineIndex: 1,
    blockIndex: 2,
    offset: 0,
    chapterHref: 'OEBPS/text2.xhtml',
    chapterLabel: '二',
    blockTextHash: hashBlockText('same text'),
  };

  it('accepts the same block', () => {
    expect(portableLocationMatches(base, 'same text')).toBe(true);
  });

  it('rejects a block whose text changed', () => {
    expect(portableLocationMatches(base, 'different text')).toBe(false);
  });

  it('accepts an unhashed position, and rejects a missing or stale one', () => {
    expect(portableLocationMatches({ ...base, blockTextHash: null }, 'anything')).toBe(true);
    expect(portableLocationMatches(null, 'x')).toBe(false);
    expect(
      portableLocationMatches({ ...base, formatVersion: 2 as unknown as 1 }, 'same text'),
    ).toBe(false);
  });
});

describe('epub_book sync entity', () => {
  it('requires the whole progress row and accepts a valid one', () => {
    expect(getSyncEntityDef('epub_book')).not.toBeNull();
    expect(() =>
      validateSyncPayload('epub_book', {
        bookId: 'a'.repeat(64),
        l2: 'ja',
        title: 'book',
        author: '',
        fileName: 'b.epub',
        location: { formatVersion: 1, spineIndex: 0, blockIndex: 0, offset: 0 },
        totalChars: 100,
        readChars: 40,
        lastReadAt: 1,
        addedAt: 1,
      }),
    ).not.toThrow();
  });

  it('rejects a partial payload', () => {
    expect(() => validateSyncPayload('epub_book', { bookId: 'a'.repeat(64) })).toThrow();
  });
});
