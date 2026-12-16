import type { Config } from 'tailwindcss';
import { typography } from '../../packages/shared/src/tokens';

type FontSizeTheme = NonNullable<NonNullable<Config['theme']>['fontSize']>;

// Bind each `text-*` size to its declared line height (SPEC-142 Task 5) so
// UI chrome cannot drift from the shared type scale.
const fontSize = Object.fromEntries(
  Object.entries(typography.fontSize).map(([step, size]) => {
    const lineHeight =
      typography.lineHeightForStep[
        step as keyof typeof typography.lineHeightForStep
      ];
    if (!lineHeight) {
      throw new Error(`Missing typography.lineHeightForStep entry for "${step}"`);
    }
    return [step, [size, { lineHeight }]] as [
      string,
      [string, { lineHeight: string }],
    ];
  }),
) as FontSizeTheme;

const config: Config = {
  darkMode: ['class'],
  content: [
    './src/**/*.{ts,tsx}',
    '../../packages/shared/src/**/*.ts',
    '../../packages/utils/src/**/*.ts',
  ],
  theme: {
    extend: {
      colors: {
        border: 'hsl(var(--border))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        primary: {
          DEFAULT: 'hsl(var(--primary))',
          foreground: 'hsl(var(--primary-foreground))',
        },
        secondary: {
          DEFAULT: 'hsl(var(--secondary))',
          foreground: 'hsl(var(--secondary-foreground))',
        },
        destructive: {
          DEFAULT: 'hsl(var(--destructive))',
          foreground: 'hsl(var(--destructive-foreground))',
        },
        muted: {
          DEFAULT: 'hsl(var(--muted))',
          foreground: 'hsl(var(--muted-foreground))',
        },
        accent: {
          DEFAULT: 'hsl(var(--accent))',
          foreground: 'hsl(var(--accent-foreground))',
        },
        // Pro/upgrade accent (SPEC-134 §2) — CTA fill, banner border/tint,
        // Pro badges. `warning` keeps its own meaning (real warnings).
        pro: {
          DEFAULT: 'hsl(var(--pro))',
          foreground: 'hsl(var(--pro-foreground))',
        },
        popover: {
          DEFAULT: 'hsl(var(--popover))',
          foreground: 'hsl(var(--popover-foreground))',
        },
        card: {
          DEFAULT: 'hsl(var(--card))',
          foreground: 'hsl(var(--card-foreground))',
        },
        // Highlighted text (term marks, search hits, highlighted runs).
        // One look everywhere — see SPEC-046 §1.4.
        highlight: {
          DEFAULT: 'hsl(var(--highlight))',
          foreground: 'hsl(var(--highlight-foreground))',
        },
        // Saved-word highlight (solid per theme; identical on web/mobile).
        'saved-word': 'hsl(var(--saved-word))',
        // Level badge fills (alpha-capable for the subtle /10 tint) and the
        // theme-aware subtle-badge text colors (SPEC-142 Task 4).
        level1: 'hsl(var(--level1) / <alpha-value>)',
        level2: 'hsl(var(--level2) / <alpha-value>)',
        level3: 'hsl(var(--level3) / <alpha-value>)',
        level4: 'hsl(var(--level4) / <alpha-value>)',
        level5: 'hsl(var(--level5) / <alpha-value>)',
        level6: 'hsl(var(--level6) / <alpha-value>)',
        level7: 'hsl(var(--level7) / <alpha-value>)',
        'level1-text': 'hsl(var(--level1-text))',
        'level2-text': 'hsl(var(--level2-text))',
        'level3-text': 'hsl(var(--level3-text))',
        'level4-text': 'hsl(var(--level4-text))',
        'level5-text': 'hsl(var(--level5-text))',
        'level6-text': 'hsl(var(--level6-text))',
        'level7-text': 'hsl(var(--level7-text))',
        brand: {
          50: '#f6edfa',
          100: '#ecdbf5',
          200: '#d9b7eb',
          300: '#c493e0',
          400: '#a06ad0',
          500: '#7d2fba',
          600: '#69279c',
          700: '#55207e',
          800: '#411861',
          900: '#2d1143',
        },
        warm: {
          50: '#fff4e6',
          100: '#ffe8cc',
          200: '#ffd8a8',
          300: '#ffc078',
          400: '#ffa94d',
          500: '#ff922b',
          600: '#fd7e14',
          700: '#f76707',
          800: '#e8590c',
          900: '#d9480f',
        },
        surface: {
          DEFAULT: '#ffffff',
          secondary: '#f8f9fa',
          tertiary: '#f1f3f5',
          dark: '#0B0D18',
          'dark-secondary': '#1a1d2e',
          'dark-tertiary': '#252840',
        },
      },
      fontFamily: {
        // The UI family is selected from the active L1 by the language
        // providers. Do not put JP/SC/TC faces in one fallback list: the
        // first installed face that contains Han wins, regardless of lang.
        sans: ['var(--lp-ui-font-family, var(--font-inter))', 'system-ui', 'sans-serif'],
        // Tailwind's default serif stack. CJK serif faces are NOT listed
        // here — merging per-script stacks into one class would let one
        // language's Han face win for every language (see the sans comment).
        // Tokenized-text containers carry a lang tag, and the globals.css
        // `.font-serif[lang]` rules resolve the correct per-script serif
        // stack for them.
        serif: ['ui-serif', 'Georgia', 'Cambria', 'Times New Roman', 'Times', 'serif'],
        mono: ['JetBrains Mono', 'Fira Code', 'monospace'],
      },
      fontSize,
    },
  },
  plugins: [require('tailwindcss-animate'), require('@tailwindcss/typography')],
};

export default config;
