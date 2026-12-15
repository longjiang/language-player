import { expect, it } from 'vitest';
import { splitInflectionColumns } from './inflection-columns';

it('keeps narrow tables and single rows in one column', () => {
  expect(splitInflectionColumns(['a', 'b', 'c'], false)).toEqual([
    ['a', 'b', 'c'],
  ]);
  expect(splitInflectionColumns(['a'], true)).toEqual([
    ['a'],
  ]);
});

it('splits wide tables column-major and balances the count', () => {
  expect(splitInflectionColumns(['a', 'b', 'c', 'd'], true)).toEqual([
    ['a', 'b'],
    ['c', 'd'],
  ]);
  expect(splitInflectionColumns(['a', 'b', 'c', 'd', 'e'], true)).toEqual([
    ['a', 'b', 'c'],
    ['d', 'e'],
  ]);
});
