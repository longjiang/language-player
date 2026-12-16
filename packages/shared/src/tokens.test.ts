import { describe, expect, it } from 'vitest';
import { darkSemantic, lightSemantic, typography } from './tokens';

describe('typography step line heights', () => {
  it('declares exactly one line height for every font-size step', () => {
    expect(Object.keys(typography.lineHeightForStep).sort()).toEqual(
      Object.keys(typography.fontSize).sort(),
    );
  });

  it('uses positive rem line heights at least as large as each font size', () => {
    for (const step of Object.keys(typography.fontSize)) {
      const lineHeight =
        typography.lineHeightForStep[
          step as keyof typeof typography.lineHeightForStep
        ];
      expect(lineHeight, step).toMatch(/^\d+(\.\d+)?rem$/);
      const sizeRem = parseFloat(
        typography.fontSize[step as keyof typeof typography.fontSize],
      );
      const lineRem = parseFloat(lineHeight);
      expect(lineRem, step).toBeGreaterThanOrEqual(sizeRem);
    }
  });

  it('keeps 5xl at 48px (3rem), equivalent to Tailwind unitless 1 at 3rem', () => {
    expect(typography.fontSize['5xl']).toBe('3rem');
    expect(typography.lineHeightForStep['5xl']).toBe('3rem');
  });
});

describe('level-6 primary parity', () => {
  it('uses the theme primary for bg-level6 in both themes', () => {
    expect(lightSemantic.level6).toBe(lightSemantic.primary);
    expect(darkSemantic.level6).toBe(darkSemantic.primary);
  });
});
