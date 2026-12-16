import { describe, expect, it } from 'vitest';
import {
  computeRubyLineMetrics,
  rubyBaseLeading,
  rubyLinePitch,
  rubyReadingBand,
  rubyReadingSize,
} from './ruby-layout';

describe('ruby line pitch', () => {
  it('matches the 16px / 1.625 reader default', () => {
    expect(rubyBaseLeading(16, 1.625)).toBe(26);
    expect(rubyReadingSize(16)).toBe(9);
    expect(rubyReadingBand(16)).toBe(13);
    expect(rubyLinePitch(16, 1.625, false)).toBe(26);
    expect(rubyLinePitch(16, 1.625, true)).toBe(39);
    expect(computeRubyLineMetrics(16, 26)).toEqual({
      baseLeading: 26,
      readingSize: 9,
      readingBand: 13,
      rubyPitch: 39,
    });
  });

  it('scales the reading band with the base font size', () => {
    // Heading scale 24px at 1.625: base 39, reading 13, band 18.
    expect(rubyLinePitch(24, 1.625, true)).toBe(57);
    // Zoom 1.125 (18px): base 29, reading 10, band 14.
    expect(rubyLinePitch(18, 1.625, true)).toBe(43);
    expect(rubyLinePitch(18, 1.625, false)).toBe(29);
  });

  it('keeps a minimum reading size for tiny type', () => {
    expect(rubyReadingSize(8)).toBe(8);
    expect(rubyLinePitch(8, 1.625, true)).toBe(25);
  });

  it('respects the user leading for both modes', () => {
    expect(rubyLinePitch(16, 2, false)).toBe(32);
    expect(rubyLinePitch(16, 2, true)).toBe(45);
  });
});
