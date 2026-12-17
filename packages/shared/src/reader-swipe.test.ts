import { expect, it } from 'vitest';
import { readerSwipe } from './reader-swipe';

it('pages left and right only for intentional swipes at fit scale', () => {
  expect(readerSwipe(-80, 8, 1)).toBe(1);
  expect(readerSwipe(72, -10, 1)).toBe(-1);
  expect(readerSwipe(30, 1, 1)).toBe(0);
  expect(readerSwipe(60, 55, 1)).toBe(0);
  expect(readerSwipe(-160, 0, 1.2)).toBe(0);
});
