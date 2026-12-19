import { expect, it } from 'vitest';
import { readerPageDrag, readerPageFlick, readerSwipe } from './reader-swipe';

it('pages left and right only for intentional swipes at fit scale', () => {
  expect(readerSwipe(-80, 8, 1)).toBe(1);
  expect(readerSwipe(72, -10, 1)).toBe(-1);
  expect(readerSwipe(30, 1, 1)).toBe(0);
  expect(readerSwipe(60, 55, 1)).toBe(0);
  expect(readerSwipe(-160, 0, 1.2)).toBe(0);
});

const both = { canPrev: true, canNext: true };
it('shows just the horizontal drag and clamps it to one available page', () => {
  expect(readerPageDrag(-72, 4, 320, both)).toBe(-72);
  expect(readerPageDrag(1000, 0, 320, both)).toBe(320);
  expect(readerPageDrag(40, 50, 320, both)).toBe(0);
  expect(readerPageDrag(90, 5, 320, { ...both, canPrev: false })).toBe(0);
  expect(readerPageDrag(-90, 5, 320, { ...both, canNext: false })).toBe(0);
});
it('settles a deliberate drag or flick but never commits a short or vertical gesture', () => {
  expect(readerPageFlick(64, 3, 0, 450, both)).toBe(-1);
  expect(readerPageFlick(-15, 2, -900, 450, both)).toBe(1);
  expect(readerPageFlick(-15, 2, 900, 450, both)).toBe(0);
  expect(readerPageFlick(-15, 2, -100, 450, both)).toBe(0);
  expect(readerPageFlick(-15, 15, -900, 450, both)).toBe(0);
  expect(readerPageFlick(-300, 0, -900, 450, { ...both, canNext: false })).toBe(0);
});
