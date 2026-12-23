import { describe, expect, it } from 'vitest';
import { lightSemantic, darkSemantic } from './tokens';
import {
  WCAG_AA_LARGE_TEXT,
  WCAG_AA_NORMAL_TEXT,
  WCAG_AA_NON_TEXT,
  compositeOver,
  contrastRatio,
  hslChannelsToRgb,
  parseHexColor,
  relativeLuminance,
  requiredContrast,
  rgbToCss,
  rgbToHex,
  type Rgb,
} from './contrast';

const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];

describe('contrast helpers (SPEC-142)', () => {
  it('parses six-digit hex colors', () => {
    expect(parseHexColor('#ffffff')).toEqual(WHITE);
    expect(parseHexColor('#000000')).toEqual(BLACK);
    expect(parseHexColor('#69279c')).toEqual([0x69, 0x27, 0x9c]);
  });

  it('rejects unsupported hex forms instead of silently guessing', () => {
    expect(() => parseHexColor('#fff')).toThrow(/unsupported color/);
    expect(() => parseHexColor('white')).toThrow(/unsupported color/);
  });

  it('converts token HSL channels to RGB', () => {
    expect(hslChannelsToRgb('0 0% 100%')).toEqual(WHITE);
    expect(hslChannelsToRgb('0 0% 0%')).toEqual(BLACK);
    // SPEC-046 §1.1 light brand primary. The HSL conversion yields
    // rgb(105, 39, 155); the hex column there is one blue channel step off
    // (155.04 rounds down). The token is the HSL value, so this is the
    // color a browser resolves.
    expect(hslChannelsToRgb('274 60% 38%')).toEqual([105, 39, 155]);
  });

  it('computes the WCAG luminance of black and white', () => {
    expect(relativeLuminance(BLACK)).toBeCloseTo(0, 6);
    expect(relativeLuminance(WHITE)).toBeCloseTo(1, 6);
  });

  it('computes known contrast ratios', () => {
    expect(contrastRatio(BLACK, WHITE)).toBeCloseTo(21, 5);
    expect(contrastRatio(WHITE, BLACK)).toBeCloseTo(21, 5);
    expect(contrastRatio(WHITE, WHITE)).toBeCloseTo(1, 5);
    expect(contrastRatio(BLACK, BLACK)).toBeCloseTo(1, 5);
  });

  it('composites translucent layers over the surface beneath them', () => {
    expect(compositeOver(BLACK, WHITE, 0.5)).toEqual([127.5, 127.5, 127.5]);
    expect(compositeOver(BLACK, WHITE, 1)).toEqual(BLACK);
    expect(compositeOver(BLACK, WHITE, 0)).toEqual(WHITE);
    // Out-of-range alpha is clamped.
    expect(compositeOver(BLACK, WHITE, 2)).toEqual(BLACK);
    expect(compositeOver(BLACK, WHITE, -1)).toEqual(WHITE);
  });

  it('uses the SPEC-142 AA thresholds per text category', () => {
    expect(requiredContrast('normal')).toBe(WCAG_AA_NORMAL_TEXT);
    expect(requiredContrast('large')).toBe(WCAG_AA_LARGE_TEXT);
    expect(requiredContrast('non-text')).toBe(WCAG_AA_NON_TEXT);
    expect(requiredContrast('normal')).toBe(4.5);
    expect(requiredContrast('large')).toBe(3);
    expect(requiredContrast('non-text')).toBe(3);
  });

  it('formats resolved colors for CSS swatches', () => {
    expect(rgbToCss([255, 255, 255])).toBe('rgb(255 255 255)');
    expect(rgbToCss([127.5, 0, 255])).toBe('rgb(128 0 255)');
  });

  it('formats resolved colors as hex for React Native inline styles', () => {
    expect(rgbToHex([255, 255, 255])).toBe('#ffffff');
    expect(rgbToHex([127.5, 0, 255])).toBe('#8000ff');
  });
});

describe('read-aloud highlight', () => {
  it.each([['light', lightSemantic], ['dark', darkSemantic]] as const)('preserves AA normal text contrast in the %s theme', (_theme, colors) => {
    expect(contrastRatio(hslChannelsToRgb(colors.foreground), hslChannelsToRgb(colors.highlight))).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT);
  });
});
