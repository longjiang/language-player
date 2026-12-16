// ──────────────────────────────────────────────
// Shared Design Tokens
// Single source of truth for colors, typography, spacing, and
// border radius. Both web (Tailwind CSS) and mobile (NativeWind)
// consume these values.
//
// Canonical format: HSL for colors, rem for sizing.
// Mobile converts HSL → hex and rem → px via the helper functions.
// ──────────────────────────────────────────────

// ── Color Scales (HSL channels, space-separated: "H S% L%") ──
// Raw color palette. Components should use semantic tokens below,
// not these raw scales directly.

export const colors = {
  blue: {
    50: '214 100% 97%',
    100: '214 95% 93%',
    200: '214 90% 85%',
    300: '217 91% 75%',
    400: '224 82% 65%',
    500: '228 74% 59%',
    600: '232 65% 52%',
    700: '235 58% 46%',
    800: '237 52% 40%',
    900: '239 47% 34%',
  },
  warm: {
    50: '30 100% 96%',
    100: '28 100% 90%',
    200: '27 100% 82%',
    300: '26 100% 74%',
    400: '25 100% 66%',
    500: '24 100% 62%', // ← accent
    600: '22 88% 55%',
    700: '20 76% 48%',
    800: '18 68% 42%',
    900: '16 60% 36%',
  },
  neutral: {
    50: '210 20% 98%',
    100: '210 17% 94%',
    200: '214 20% 85%',
    300: '215 14% 65%',
    400: '215 14% 46%',
    500: '222 47% 25%',
    600: '222 47% 18%',
    700: '222 47% 14%',
    800: '230 30% 10%',
    900: '230 30% 8%',
  },
  red: {
    50: '0 86% 97%',
    100: '0 93% 94%',
    200: '0 96% 89%',
    300: '0 94% 82%',
    400: '0 91% 71%',
    500: '0 84% 60%', // ← destructive
    600: '0 72% 51%',
    700: '0 74% 42%',
    800: '0 70% 35%',
    900: '0 63% 31%',
  },
  green: {
    50: '138 76% 97%',
    100: '141 84% 93%',
    200: '141 79% 85%',
    300: '142 77% 73%',
    400: '142 69% 58%',
    500: '142 71% 45%', // ← success
    600: '142 76% 36%',
    700: '142 72% 29%',
    800: '143 64% 24%',
    900: '144 61% 20%',
  },
  yellow: {
    50: '48 100% 96%',
    100: '48 96% 89%',
    200: '48 97% 77%',
    300: '46 97% 65%',
    400: '43 96% 56%',
    500: '38 92% 50%', // ← warning
    600: '32 95% 44%',
    700: '26 90% 37%',
    800: '23 83% 31%',
    900: '22 78% 26%',
  },
} as const;

// ── Semantic Color Tokens ────────────────────
// Components use these, not raw scales. Enables dark mode via swapping.

export interface SemanticColors {
  background: string;
  foreground: string;
  card: string;
  cardForeground: string;
  popover: string;
  popoverForeground: string;
  primary: string;
  primaryForeground: string;
  secondary: string;
  secondaryForeground: string;
  muted: string;
  mutedForeground: string;
  accent: string;
  accentForeground: string;
  destructive: string;
  destructiveForeground: string;
  success: string;
  successForeground: string;
  warning: string;
  warningForeground: string;
  /**
   * Pro/upgrade accent (SPEC-134 §2). One yellow for anything Pro: the CTA
   * fill, the banner border/tint, and Pro badges. Deliberately aliased to the
   * saved-word yellow today; `warning` keeps its own meaning (real warnings).
   */
  pro: string;
  /** Text/icon on a `pro` fill — dark on yellow for contrast. */
  proForeground: string;
  /** Background of highlighted text (matched term, search hit, highlighted run). */
  highlight: string;
  /** Foreground of highlighted text — bright brand purple in dark mode. */
  highlightForeground: string;
  /** Background of a saved-word highlight (solid per theme; identical on web/mobile). */
  savedWord: string;
  /** Solid fills for level badges 1–7 (white text passes AA on each). */
  level1: string;
  level2: string;
  level3: string;
  level4: string;
  level5: string;
  level6: string;
  level7: string;
  /** Theme-aware text colors for the subtle level-badge variant (1–7). */
  level1Text: string;
  level2Text: string;
  level3Text: string;
  level4Text: string;
  level5Text: string;
  level6Text: string;
  level7Text: string;
  border: string;
  input: string;
  ring: string;
}

// Light theme values match apps/web/src/app/globals.css CSS custom properties.
export const lightSemantic: SemanticColors = {
  background: '0 0% 100%',
  foreground: '222 47% 11%',
  card: '0 0% 100%',
  cardForeground: '222 47% 11%',
  popover: '0 0% 100%',
  popoverForeground: '222 47% 11%',
  primary: '274 60% 38%', // ← brand purple (light) #69279c
  primaryForeground: '0 0% 100%',
  secondary: colors.neutral[100],
  secondaryForeground: '222 47% 11%',
  muted: colors.neutral[100],
  // AA on the muted surface (4.72:1; was 4.22:1 at neutral[400]).
  mutedForeground: '215 14% 43%',
  accent: colors.warm[500],
  accentForeground: '0 0% 100%',
  destructive: colors.red[500],
  destructiveForeground: '0 0% 100%',
  success: colors.green[500],
  successForeground: '0 0% 100%',
  warning: colors.yellow[500],
  warningForeground: '0 0% 100%',
  // Pro accent (SPEC-134 §2): the saved-word yellow, with a dark on-color so
  // the CTA label and badges stay readable on the fill in both themes.
  pro: colors.yellow[500],
  proForeground: '30 70% 10%',
  // Highlighted text (one look for term marks, search hits, and highlighted
  // runs — SPEC-046 §1.4). Light foreground is the brand purple, so light mode
  // renders exactly as before; the background is the single highlight tint
  // (≈ primary at 25% over white, resolved to a solid value so web and mobile
  // paint the identical color). Contrast 6.25:1.
  highlight: '274 45% 88%',
  highlightForeground: '274 60% 38%',
  // Saved-word tint: the old web composite (yellow-200 at 25% over white),
  // resolved to a solid value so web and mobile paint the same color.
  savedWord: '48 100% 94%',
  // Level badge fills: legacy gold (level 1) and orange (level 3) hues at the
  // lightest lightness that keeps white text above AA; the remaining levels are
  // darker shades of their legacy hues, except level 6 which mirrors the theme
  // primary (Task 10).
  level1: '38 92% 33%',
  level2: '191 59% 32%',
  level3: '21 91% 41%',
  level4: '0 78% 41%',
  level5: '217 63% 28%',
  level6: '274 60% 38%',
  level7: '160 84% 27%',
  // Subtle level-badge text: dark shades in light mode (AA on the 10% tint).
  level1Text: '40 90% 26%',
  level2Text: '191 59% 32%',
  level3Text: '20 85% 34%',
  level4Text: '0 78% 41%',
  level5Text: '217 63% 28%',
  level6Text: '303 32% 31%',
  level7Text: '160 84% 24%',
  border: colors.neutral[200],
  input: colors.neutral[200],
  ring: '274 60% 38%',
};

// Dark theme values match apps/web/src/app/globals.css CSS custom properties.
export const darkSemantic: SemanticColors = {
  background: '230 30% 8%',
  foreground: '0 0% 95%',
  card: '230 25% 12%',
  cardForeground: '0 0% 95%',
  popover: '230 25% 12%',
  popoverForeground: '0 0% 95%',
  primary: '274 60% 46%', // ← brand purple (dark) #7d2fba
  primaryForeground: '0 0% 100%',
  secondary: '230 20% 18%',
  secondaryForeground: '0 0% 95%',
  muted: '230 20% 18%',
  // AA on the muted surface (4.76:1; was 4.30:1 at 56%).
  mutedForeground: '215 14% 59%',
  accent: '24 100% 58%',
  accentForeground: '0 0% 100%',
  destructive: '0 72% 51%',
  destructiveForeground: '0 0% 100%',
  success: colors.green[500],
  successForeground: '0 0% 100%',
  warning: colors.yellow[500],
  warningForeground: '0 0% 100%',
  // Pro accent (SPEC-134 §2) — same yellow in both themes.
  pro: colors.yellow[500],
  proForeground: '30 70% 10%',
  // Highlighted text, dark mode: the tinted background stays purple, and the
  // foreground is a bright version of the brand token. 72% reaches 4.78:1 on
  // the tint (AA for normal text); the old 66% was 3.78:1. See SPEC-046 §1.4.
  highlight: '274 45% 26%',
  highlightForeground: '274 60% 72%',
  // Saved-word tint: the old web composite (yellow-200 at 25% over the dark
  // background), resolved to a solid value so web and mobile paint the same.
  savedWord: '48 15% 25%',
  // Same solid fills as light mode, except level 6 which mirrors the dark
  // primary; white text passes AA on each.
  level1: '38 92% 33%',
  level2: '191 59% 32%',
  level3: '21 91% 41%',
  level4: '0 78% 41%',
  level5: '217 63% 28%',
  level6: '274 60% 46%',
  level7: '160 84% 27%',
  // Subtle level-badge text: light shades in dark mode (AA on the 10% tint).
  level1Text: '40 90% 70%',
  level2Text: '191 70% 70%',
  level3Text: '20 90% 70%',
  level4Text: '0 90% 72%',
  level5Text: '217 80% 72%',
  level6Text: '303 60% 72%',
  level7Text: '160 70% 65%',
  border: '230 20% 22%',
  input: '230 20% 22%',
  ring: '274 60% 46%',
};

// ── Typography ──────────────────────────────

// Typography values match Next.js (apps/web/tailwind.config.ts + Inter font).
// On mobile the family names are the runtime-registered expo-font keys for the
// locally vendored static weight files in apps/mobile/assets/fonts/ — each
// weight registers under its own name (Inter_400Regular, Inter_500Medium, ...)
// so NativeWind's `font-medium` / `font-semibold` / `font-bold` utilities
// resolve to the correct font file on both iOS and Android.
export const typography = {
  fontFamily: {
    sans: 'Inter_400Regular',
    medium: 'Inter_500Medium',
    semibold: 'Inter_600SemiBold',
    bold: 'Inter_700Bold',
    mono: 'JetBrains Mono',
  },
  fontSize: {
    xs: '0.75rem', // 12px
    sm: '0.875rem', // 14px
    base: '1rem', // 16px
    lg: '1.125rem', // 18px
    xl: '1.25rem', // 20px
    '2xl': '1.5rem', // 24px
    '3xl': '1.875rem', // 30px
    '4xl': '2.25rem', // 36px
    '5xl': '3rem', // 48px
  },
  fontWeight: {
    normal: '400',
    bold: '700',
  },
  lineHeight: {
    tight: '1.25',
    normal: '1.5',
    relaxed: '1.75',
  },
  /**
   * Line height (rem) applied by each Tailwind `text-*` size utility. These
   * are the values both apps' Tailwind configs consume (SPEC-142 Task 5):
   * web via `apps/web/tailwind.config.ts`, mobile via the generated
   * `apps/mobile/tailwind.config.js`. The type scale and line height are
   * therefore bound one-to-one; `5xl` uses 3rem (48px), equivalent to
   * Tailwind's unitless `1` at the 3rem font size.
   */
  lineHeightForStep: {
    xs: '1rem', // 16px
    sm: '1.25rem', // 20px
    base: '1.5rem', // 24px
    lg: '1.75rem', // 28px
    xl: '1.75rem', // 28px
    '2xl': '2rem', // 32px
    '3xl': '2.25rem', // 36px
    '4xl': '2.5rem', // 40px
    '5xl': '3rem', // 48px
  },
} as const;

// ── Spacing (4px grid, rem units) ───────────

export const spacing = {
  0: '0',
  0.5: '0.125rem', // 2px
  1: '0.25rem', // 4px
  1.5: '0.375rem', // 6px
  2: '0.5rem', // 8px
  2.5: '0.625rem', // 10px
  3: '0.75rem', // 12px
  3.5: '0.875rem', // 14px
  4: '1rem', // 16px
  5: '1.25rem', // 20px
  6: '1.5rem', // 24px
  7: '1.75rem', // 28px
  8: '2rem', // 32px
  9: '2.25rem', // 36px
  10: '2.5rem', // 40px
  12: '3rem', // 48px
  16: '4rem', // 64px
} as const;

// ── Border Radius ───────────────────────────

export const borderRadius = {
  none: '0',
  sm: '0.25rem', // 4px
  DEFAULT: '0.75rem', // 12px
  md: '0.75rem', // 12px
  lg: '1rem', // 16px
  xl: '1.5rem', // 24px
  full: '9999px',
} as const;

// ── Platform Adapters ───────────────────────

/**
 * Convert HSL channels ("H S% L%") → hex string for React Native.
 * Portable, no platform APIs needed.
 */
export function hslToHex(hsl: string): string {
  const parts = hsl.split(' ');
  const h = parseFloat(parts[0]!);
  const s = parseFloat(parts[1]!) / 100;
  const l = parseFloat(parts[2]!) / 100;

  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
  };
  const toHex = (n: number) =>
    Math.round(255 * f(n))
      .toString(16)
      .padStart(2, '0');

  return `#${toHex(0)}${toHex(8)}${toHex(4)}`;
}

/** Build a StyleSheet-compatible color map from semantic tokens. */
export function semanticColorsForMobile(
  mode: 'light' | 'dark',
): Record<keyof SemanticColors, string> {
  const source = mode === 'light' ? lightSemantic : darkSemantic;
  const result: Record<string, string> = {};
  for (const [key, hsl] of Object.entries(source)) {
    result[key] = hslToHex(hsl as string);
  }
  return result as Record<keyof SemanticColors, string>;
}

/** Convert rem string → px number for React Native (1rem = 16px). */
export function remToPx(rem: string): number {
  return parseFloat(rem) * 16;
}

/** Build a font size record for React Native (px values). */
export function fontSizeForMobile(): Record<
  keyof typeof typography.fontSize,
  number
> {
  const result: Record<string, number> = {};
  for (const [key, rem] of Object.entries(typography.fontSize)) {
    result[key] = remToPx(rem);
  }
  return result as Record<keyof typeof typography.fontSize, number>;
}

/** Build a spacing record for React Native (px values). */
export function spacingForMobile(): Record<keyof typeof spacing, number> {
  const result: Record<string, number> = {};
  for (const [key, rem] of Object.entries(spacing)) {
    result[key] = remToPx(rem);
  }
  return result as Record<keyof typeof spacing, number>;
}

/** Build a border radius record for React Native (px values). */
export function borderRadiusForMobile(): Record<
  keyof typeof borderRadius,
  number
> {
  const result: Record<string, number> = {};
  for (const [key, rem] of Object.entries(borderRadius)) {
    if (rem === '9999px') {
      result[key] = 9999;
    } else {
      result[key] = remToPx(rem);
    }
  }
  return result as Record<keyof typeof borderRadius, number>;
}
