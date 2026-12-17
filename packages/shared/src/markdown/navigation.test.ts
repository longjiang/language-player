import { describe, expect, it } from 'vitest';
import { findNavigationAnchorBlock } from './navigation';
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
