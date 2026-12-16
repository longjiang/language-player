import { expect, it } from 'vitest';
import {
  IOS_RUBY_LINE_PIN_COMPENSATION,
  nativeRubyLinePin,
} from './native-ruby-line-pin';

it('compensates the iOS native paragraph pin by the TextKit baseline offset', () => {
  expect(IOS_RUBY_LINE_PIN_COMPENSATION).toBe(2);
  // linePitch 39 renders at 39 on iOS only when the native pin is 41.
  expect(nativeRubyLinePin('ios', 39)).toBe(41);
  expect(nativeRubyLinePin('ios', 26)).toBe(28);
});

it('leaves Android and web pins unchanged', () => {
  expect(nativeRubyLinePin('android', 39)).toBe(39);
  expect(nativeRubyLinePin('web', 39)).toBe(39);
});
