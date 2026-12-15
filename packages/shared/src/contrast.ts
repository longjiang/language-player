/**
 * WCAG contrast helpers for the shared visual-usability audit
 * (SPEC-142 Task 1).
 *
 * Pure and platform-agnostic (ADR-0003): no React/RN/Node imports. The
 * Design Workbench (web) and the contrast audit script both compute from
 * the same functions so the documented numbers and the rendered page
 * cannot disagree.
 */

import { hslToHex } from './tokens';

/** sRGB channels 0–255. Alpha is carried separately where needed. */
export type Rgb = readonly [number, number, number];

/** WCAG 2.1 AA thresholds (SPEC-142 Decision 2). */
export const WCAG_AA_NORMAL_TEXT = 4.5;
export const WCAG_AA_LARGE_TEXT = 3;
export const WCAG_AA_NON_TEXT = 3;

export type ContrastTextKind = 'normal' | 'large' | 'non-text';

/**
 * Required contrast for a text category. Normal text includes the small
 * 10–14px badges and muted translation text; large = ≥24px (or ≥18.66px
 * bold); non-text = UI boundaries/icons.
 */
export function requiredContrast(kind: ContrastTextKind): number {
  switch (kind) {
    case 'normal':
      return WCAG_AA_NORMAL_TEXT;
    case 'large':
      return WCAG_AA_LARGE_TEXT;
    case 'non-text':
      return WCAG_AA_NON_TEXT;
  }
}

const HEX_6 = /^#[0-9a-fA-F]{6}$/;

/** Parse a 6-digit hex color into 0–255 channels. Throws on other forms. */
export function parseHexColor(hex: string): Rgb {
  if (!HEX_6.test(hex)) {
    throw new Error(`[contrast] unsupported color: expected #rrggbb, got ${hex}`);
  }
  const value = parseInt(hex.slice(1), 16);
  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
}

/**
 * Convert a design-token HSL channel string ("H S% L%") to 0–255 RGB.
 * Reuses the token module's existing HSL→hex conversion so the audit and
 * the mobile adapter agree.
 */
export function hslChannelsToRgb(hsl: string): Rgb {
  return parseHexColor(hslToHex(hsl));
}

/** Composite `foreground` over `background` at opacity `alpha` (0–1). */
export function compositeOver(
  foreground: Rgb,
  background: Rgb,
  alpha: number,
): Rgb {
  const opacity = Math.max(0, Math.min(1, alpha));
  return [
    foreground[0] * opacity + background[0] * (1 - opacity),
    foreground[1] * opacity + background[1] * (1 - opacity),
    foreground[2] * opacity + background[2] * (1 - opacity),
  ];
}

/** WCAG relative luminance of an sRGB color. */
export function relativeLuminance(rgb: Rgb): number {
  const channel = (value: number) => {
    const v = Math.min(255, Math.max(0, value)) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return (
    0.2126 * channel(rgb[0]) +
    0.7152 * channel(rgb[1]) +
    0.0722 * channel(rgb[2])
  );
}

/** WCAG 2.1 contrast ratio (1–21). Order-independent. */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

/** CSS color string for a resolved (already-composited) RGB triple. */
export function rgbToCss(rgb: Rgb): string {
  const channel = (value: number) =>
    Math.round(Math.min(255, Math.max(0, value)));
  return `rgb(${channel(rgb[0])} ${channel(rgb[1])} ${channel(rgb[2])})`;
}

/**
 * Hex form of a resolved RGB triple. React Native's inline color parser is
 * the safe consumer; the web Workbench can keep using `rgbToCss`.
 */
export function rgbToHex(rgb: Rgb): string {
  const channel = (value: number) =>
    Math.round(Math.min(255, Math.max(0, value)))
      .toString(16)
      .padStart(2, '0');
  return `#${channel(rgb[0])}${channel(rgb[1])}${channel(rgb[2])}`;
}
