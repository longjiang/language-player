import { describe, expect, it } from 'vitest';
import {
  isRubyTokenizedMode,
  measureBlockBaseFontPx,
  measureRubyLineHeightRatio,
  tokenizedLineHeightPx,
  tokenizedLineHeightStyle,
} from './tokenized-line-height';

describe('tokenized line height', () => {
  it('reserves the reading band only for eligible languages in ruby mode', () => {
    expect(isRubyTokenizedMode('ja', 'ruby')).toBe(true);
    expect(isRubyTokenizedMode('zh', 'ruby')).toBe(true);
    expect(isRubyTokenizedMode('ja', false)).toBe(false);
    expect(isRubyTokenizedMode('ja', 'word')).toBe(false);
    expect(isRubyTokenizedMode('en', 'ruby')).toBe(false);
    expect(isRubyTokenizedMode('ja', 'ruby', true)).toBe(false);
  });

  it('matches the shared pitch at the 16px / 1.625 default', () => {
    expect(tokenizedLineHeightPx(16, 1.625, false)).toBe(26);
    expect(tokenizedLineHeightPx(16, 1.625, true)).toBe(39);
    expect(tokenizedLineHeightStyle(16, 1.625, false)).toBe('26px');
    expect(tokenizedLineHeightStyle(16, 1.625, true)).toBe('39px');
  });

  it('keeps the parent font size for inheritSize headings', () => {
    expect(tokenizedLineHeightStyle(null, 1.625, false)).toBe('1.625');
    expect(tokenizedLineHeightStyle(null, 1.625, true)).toBe(
      'calc(1.625em + 0.66em + 2px)',
    );
  });

  it('gives measure mirrors the same px pitch under CSS zoom', () => {
    expect(measureRubyLineHeightRatio(16, 1, 1.625, false)).toBeUndefined();
    expect(measureRubyLineHeightRatio(16, 1, 1.625, true)).toBe(39 / 16);
    // At zoom 1.125 the visible paragraph is 18px and its ruby pitch 43px.
    expect(measureRubyLineHeightRatio(16, 1.125, 1.625, true)).toBeCloseTo(43 / 18, 10);
    expect(measureBlockBaseFontPx({ type: 'paragraph' })).toBe(16);
    expect(measureBlockBaseFontPx({ type: 'heading', depth: 1 })).toBe(24);
    expect(measureBlockBaseFontPx({ type: 'heading', depth: 2 })).toBe(20);
    expect(measureBlockBaseFontPx({ type: 'heading', depth: 3 })).toBe(18);
  });
});
