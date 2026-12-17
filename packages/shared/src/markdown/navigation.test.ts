import { describe, expect, it } from 'vitest';
import { extractReaderHeadings, findNavigationAnchorBlock } from './navigation';
import type { ReaderNavigationItem } from './fetch-page';

const blocks = [
  { kind: 'text', type: 'heading', text: 'Article title' },
  { kind: 'text', type: 'paragraph', text: 'Intro paragraph.' },
  { kind: 'text', type: 'heading', text: 'Section One' },
  { kind: 'text', type: 'paragraph', text: 'Body of section one.' },
  { kind: 'image', uri: 'x.png', alt: '' },
];

describe('findNavigationAnchorBlock', () => {
  it('resolves an anchor to the matching cleaned heading block', () => {
    const item: ReaderNavigationItem = {
      level: 2,
      text: 'Jump to section',
      href: '#sec-1',
      anchorText: 'Section One',
    };
    expect(findNavigationAnchorBlock(blocks, item)).toBe(2);
  });

  it('returns null for a missing target or an external link', () => {
    expect(findNavigationAnchorBlock(blocks, {
      level: 2, text: 'Gone', href: '#missing',
    })).toBeNull();
    expect(findNavigationAnchorBlock(blocks, {
      level: 2, text: 'External', href: 'https://example.com/a',
    })).toBeNull();
  });

  it('handles empty block lists', () => {
    expect(findNavigationAnchorBlock(null, {
      level: 2, text: 'Section One', href: '#sec-1',
    })).toBeNull();
  });
});

describe('extractReaderHeadings', () => {
  it('omits the leading H1 document title but keeps section headings', () => {
    const headings = extractReaderHeadings([
      { kind: 'text', type: 'heading', text: 'Article title', depth: 1 },
      { kind: 'text', type: 'paragraph', text: 'Intro' },
      { kind: 'text', type: 'heading', text: 'Section One', depth: 2 },
      { kind: 'text', type: 'heading', text: 'Subsection', depth: 3 },
    ]);
    expect(headings).toEqual([
      { blockIndex: 2, text: 'Section One', depth: 2 },
      { blockIndex: 3, text: 'Subsection', depth: 3 },
    ]);
  });

  it('returns empty when the only heading is the document title', () => {
    expect(extractReaderHeadings([
      { kind: 'text', type: 'heading', text: 'Only title', depth: 1 },
      { kind: 'text', type: 'paragraph', text: 'Body' },
    ])).toEqual([]);
  });

  it('keeps a later H1 when it is not the first text block', () => {
    expect(extractReaderHeadings([
      { kind: 'text', type: 'paragraph', text: 'Preface' },
      { kind: 'text', type: 'heading', text: 'Part One', depth: 1 },
    ])).toEqual([{ blockIndex: 1, text: 'Part One', depth: 1 }]);
  });
});
