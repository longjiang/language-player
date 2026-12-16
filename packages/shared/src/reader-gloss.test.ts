import { expect, it } from 'vitest';
import { readerGloss } from './first-gloss';

it('selects an attested sense without modifying the cached dictionary entry', () => {
  const senses = ['中间，半', '（经济）手段；财力'];
  expect(readerGloss(senses, '由于缺乏财力')).toBe('财力');
  expect(readerGloss(senses, '两者中间的手段')).toBe('中间');
  expect(readerGloss(senses)).toBe('中间');
  expect(readerGloss(['middle', 'means'], 'no means available')).toBe('means');
  expect(readerGloss(['middle', 'mean'], 'no means available')).toBe('middle');
});
