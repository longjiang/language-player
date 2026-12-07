import { describe, expect, it } from 'vitest';
import { remoteShelfItems, shelfSurfaceHasContent } from './constants';

const item = (sha: string, l2: string, kind = 'image') => ({ kind, sha256: sha, l2 });

describe('remoteShelfItems', () => {
  it('lists shelf items of the asked kind and language that the device lacks', () => {
    expect(
      remoteShelfItems([item('a', 'fr'), item('b', 'fr')], ['a'], 'image', 'fr').map((r) => r.sha256),
    ).toEqual(['b']);
  });

  it('never mixes kinds — an image must not render on the book shelf', () => {
    const out = remoteShelfItems(
      [item('d', 'fr', 'ebook'), item('e', 'fr', 'image')],
      [],
      'ebook',
      'fr',
    );
    expect(out.map((r) => r.sha256)).toEqual(['d']);
  });

  it('shows an untagged item everywhere, and skips other languages', () => {
    expect(remoteShelfItems([item('f', '')], [], 'image', 'fr')).toHaveLength(1);
    expect(remoteShelfItems([item('g', 'ja')], [], 'image', 'fr')).toHaveLength(0);
  });

  it('does not repeat what this device already holds', () => {
    expect(remoteShelfItems([item('h', 'fr')], ['h'], 'image', 'fr')).toHaveLength(0);
  });
});

describe('shelfSurfaceHasContent', () => {
  it('counts a shelf item, so a fresh device still renders its shelf', () => {
    expect(shelfSurfaceHasContent(0, 3)).toBe(true);
    expect(shelfSurfaceHasContent(2, 0)).toBe(true);
  });

  it('is empty only when nothing exists anywhere', () => {
    expect(shelfSurfaceHasContent(0, 0)).toBe(false);
  });
});
