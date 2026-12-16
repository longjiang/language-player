import { expect, it } from 'vitest';
import { canMirrorSettingsPair } from './settings-pair';

it('prevents a startup pair from stamping defaults before this account restores', () => {
  expect(canMirrorSettingsPair(undefined, null, true)).toBe(false);
  expect(canMirrorSettingsPair('a', null, true)).toBe(false);
  expect(canMirrorSettingsPair('a', 'b', true)).toBe(false);
  expect(canMirrorSettingsPair('a', 'a', false)).toBe(false);
  expect(canMirrorSettingsPair('a', 'a', true)).toBe(true);
});
