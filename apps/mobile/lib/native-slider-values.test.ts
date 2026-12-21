import { describe, expect, it } from 'vitest';
import { nativeSliderShift } from './native-slider-values';

describe('iOS slider transport', () => {
  it('passes a saved negative PDF offset above zero and keeps its track position', () => {
    const min = -50, max = 50, value = -13;
    const shift = nativeSliderShift(min, true);
    expect([min + shift, value + shift, max + shift]).toEqual([1, 38, 101]);
    expect((value + shift - (min + shift)) / (max - min)).toBe(0.37);
    expect(38 - shift).toBe(value);
    expect(51 - shift).toBe(0);
  });

  it('leaves unsigned iOS sliders and non-iOS values unchanged', () => {
    expect(nativeSliderShift(0.5, true)).toBe(0);
    expect(nativeSliderShift(-50, false)).toBe(0);
  });
});
