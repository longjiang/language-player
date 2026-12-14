import { describe, expect, it } from 'vitest';
import type { DictionaryEntry } from '@langplayer/shared';
import { fillPopupGroups } from './popup-fallback';

describe('mobile popup fallback', () => {
  const card = { head: 'ir' } as DictionaryEntry;
  const failed = async () => { throw new Error('timeout'); };

  it('retains a valid lemma if the surface request times out', async () => {
    const groups = [[card], []];
    await fillPopupGroups(groups, [0, 1], failed, () => false);
    expect(groups).toEqual([[card], []]);
  });

  it('tries the surface when the predicted lemma fails', async () => {
    const groups = [[], []];
    await fillPopupGroups(groups, [0, 1], async i => i ? [card] : failed(), () => false);
    expect(groups).toEqual([[], [card]]);
  });

  it('reports an error if no lookup succeeded', async () => {
    await expect(fillPopupGroups([[]], [0], failed, () => false)).rejects.toThrow('timeout');
  });
});
