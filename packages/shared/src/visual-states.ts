/**
 * Visual-usability state matrix (SPEC-142 Task 1).
 *
 * The single list of every color pairing that produces a required semantic
 * state, plus the sample content used by the Design Workbench. The audit
 * script, the contrast tests, and the Workbench all read from here so the
 * reported numbers and the rendered specimens cannot drift apart.
 *
 * This is a diagnosis of the *current* implementation, including raw
 * Tailwind palette classes that do not come from a semantic token. The raw
 * values are recorded with the class that currently produces them, and
 * `pairUsesRawColor` flags them for the report. Task 4 replaces them.
 */

import {
  compositeOver,
  contrastRatio,
  hslChannelsToRgb,
  parseHexColor,
  requiredContrast,
  type ContrastTextKind,
  type Rgb,
} from './contrast';
import { darkSemantic, lightSemantic, type SemanticColors } from './tokens';

export type VisualTheme = 'light' | 'dark';
export type VisualStatePlatform = 'web' | 'mobile';

/**
 * Section order for the Design Workbench on both platforms (SPEC-142
 * Tasks 2/3). The section components differ per platform; the order does not.
 */
export const DESIGN_WORKBENCH_SECTIONS = [
  'color',
  'text-states',
  'typography',
  'controls',
] as const;

export type DesignWorkbenchSectionId =
  (typeof DESIGN_WORKBENCH_SECTIONS)[number];

export type VisualStateId =
  | 'saved-word'
  | 'key-term'
  | 'translation-highlight'
  | 'muted-translation'
  | 'level-badge'
  | 'selected-token'
  | 'note-badge';

export interface VisualStateDefinition {
  id: VisualStateId;
  /** English label for the generated audit report. */
  label: string;
  description: string;
}

export const VISUAL_STATES: readonly VisualStateDefinition[] = [
  {
    id: 'saved-word',
    label: 'Saved word highlight',
    description: 'The tint behind a word the learner has saved.',
  },
  {
    id: 'key-term',
    label: 'Key term highlight',
    description: 'A key term or search match, painted with the shared highlight look (SPEC-046 §1.4).',
  },
  {
    id: 'translation-highlight',
    label: 'Translation highlight',
    description: 'The matched term (or hovered sentence) in a translation, using the same highlight look.',
  },
  {
    id: 'muted-translation',
    label: 'Muted translation',
    description: 'Translation text at reduced emphasis, on the background, card, and muted surfaces.',
  },
  {
    id: 'level-badge',
    label: 'Level badge',
    description: 'Proficiency level badge: solid, subtle, pill, and the muted grammar-row variant.',
  },
  {
    id: 'selected-token',
    label: 'Selected token',
    description: 'The token currently selected in a surface.',
  },
  {
    id: 'note-badge',
    label: 'Note badge',
    description: 'Inline note number badge, normal and muted.',
  },
];

/** Translation key for each state heading in the Design Workbench (web + mobile). */
export const VISUAL_STATE_LABEL_KEYS = {
  'saved-word': 'label.saved_word_highlight',
  'key-term': 'label.key_term_highlight',
  'translation-highlight': 'label.translation_highlight',
  'muted-translation': 'label.muted_translation',
  'level-badge': 'label.level_badge',
  'selected-token': 'label.selected_token',
  'note-badge': 'label.note_badge',
} as const satisfies Record<VisualStateId, string>;

/** A semantic token (theme-resolved) or a raw color literal from the current classes. */
export type VisualColorSpec =
  | { kind: 'token'; token: keyof SemanticColors }
  | { kind: 'hex'; hex: string };

export interface VisualColorLayer {
  color: VisualColorSpec;
  /** Opacity applied to this layer before compositing; omitted = 1. */
  alpha?: number;
  /** The class / inline style that currently produces this color. */
  asClass?: string;
}

export interface VisualStatePair {
  /** Unique across the matrix. */
  id: string;
  state: VisualStateId;
  /** Human-readable variant label for the report / Workbench row. */
  label: string;
  platform: VisualStatePlatform;
  /** Text category used to pick the WCAG threshold. */
  textSize: ContrastTextKind;
  foreground: VisualColorLayer;
  background: VisualColorLayer;
  /** Surface a translucent background is composited over; defaults to background. */
  surface?: VisualColorLayer;
  /** Where the current implementation produces this pair (file:line). */
  sources: string[];
  /** Production font size when known, for context in the report. */
  renderedFontSizePx?: number;
}

export interface ResolvedVisualPair {
  foreground: Rgb;
  background: Rgb;
  ratio: number;
  required: number;
  passes: boolean;
}

/** Sample sentences used by the Typography section. */
export const VISUAL_SAMPLE_SENTENCES = [
  { id: 'latin', lang: 'en', text: 'The quick brown fox jumps over the lazy dog.' },
  { id: 'chinese', lang: 'zh-Hans', text: '古今多少事，都付笑谈中。' },
  { id: 'japanese', lang: 'ja', text: '日本語の文章を読みます。' },
  { id: 'arabic', lang: 'ar', text: 'اللغة العربية جميلة وواسعة.' },
  { id: 'vietnamese', lang: 'vi', text: 'Tiếng Việt có nhiều dấu thanh.' },
] as const;

/** Words used by the token-state specimens (saved / highlighted / selected). */
export const VISUAL_TOKEN_SAMPLES = [
  { id: 'latin', l2Code: 'en', lang: 'en', word: 'saved' },
  { id: 'chinese', l2Code: 'zh', lang: 'zh-Hans', word: '保存' },
  { id: 'japanese', l2Code: 'ja', lang: 'ja', word: '保存' },
  { id: 'arabic', l2Code: 'ar', lang: 'ar', word: 'محفوظ' },
] as const;

/** Translation specimens. `highlight` must be a substring of `text`. */
export const VISUAL_TRANSLATION_SAMPLES = [
  { id: 'latin', lang: 'en', text: 'This sentence is translated.', highlight: 'translated' },
  { id: 'chinese', lang: 'zh-Hans', text: '这是一个翻译过的句子。', highlight: '翻译过' },
  { id: 'arabic', lang: 'ar', text: 'هذه جملة مترجمة.', highlight: 'مترجمة' },
] as const;

// ── Constructors ──────────────────────────────────────────────

function token(name: keyof SemanticColors, asClass?: string): VisualColorLayer {
  return {
    color: { kind: 'token', token: name },
    ...(asClass ? { asClass } : {}),
  };
}

function hex(value: string, asClass?: string, alpha?: number): VisualColorLayer {
  return {
    color: { kind: 'hex', hex: value },
    ...(alpha != null ? { alpha } : {}),
    ...(asClass ? { asClass } : {}),
  };
}

// Raw Tailwind palette values currently used by the level helpers.
const WEB_LEVEL_SOLID = [
  { level: 1, color: '#f59e0b', className: 'bg-amber-500' },
  { level: 2, color: '#0e7490', className: 'bg-cyan-700' },
  { level: 3, color: '#ea580c', className: 'bg-orange-600' },
  { level: 4, color: '#b91c1c', className: 'bg-red-700' },
  { level: 5, color: '#1e3a8a', className: 'bg-blue-900' },
  { level: 6, color: '#7e22ce', className: 'bg-purple-700' },
  { level: 7, color: '#10b981', className: 'bg-emerald-500' },
] as const;

const WEB_LEVEL_SUBTLE = [
  { level: 1, text: '#fbbf24', textClass: 'text-amber-400', bg: '#f59e0b', bgClass: 'bg-amber-500/10' },
  { level: 2, text: '#22d3ee', textClass: 'text-cyan-400', bg: '#0e7490', bgClass: 'bg-cyan-700/10' },
  { level: 3, text: '#fb923c', textClass: 'text-orange-400', bg: '#ea580c', bgClass: 'bg-orange-600/10' },
  { level: 4, text: '#f87171', textClass: 'text-red-400', bg: '#b91c1c', bgClass: 'bg-red-700/10' },
  { level: 5, text: '#60a5fa', textClass: 'text-blue-400', bg: '#1e3a8a', bgClass: 'bg-blue-900/10' },
  { level: 6, text: '#c084fc', textClass: 'text-purple-400', bg: '#7e22ce', bgClass: 'bg-purple-700/10' },
  { level: 7, text: '#34d399', textClass: 'text-emerald-400', bg: '#10b981', bgClass: 'bg-emerald-500/10' },
] as const;

// Mobile sends LEVEL_HEX_COLORS (packages/shared/src/levels.ts) inline;
// these are NOT the same values as the web Tailwind classes above.
const MOBILE_LEVEL_SOLID = [
  { level: 1, color: '#f8b51e' },
  { level: 2, color: '#267f94' },
  { level: 3, color: '#fd4f1c' },
  { level: 4, color: '#bb1718' },
  { level: 5, color: '#1b3e76' },
  { level: 6, color: '#6a3669' },
  { level: 7, color: '#10b981' },
] as const;

const MUTED_SURFACES = ['background', 'card', 'muted'] as const;

const SAVED_WORD_SOURCES: Record<VisualStatePlatform, string> = {
  web: 'apps/web/src/components/token-span.tsx:462-463',
  mobile: 'apps/mobile/components/tokenized-text-spans.tsx:173,199,325,577',
};

const KEY_TERM_SOURCES: Record<VisualStatePlatform, string[]> = {
  web: ['apps/web/src/lib/highlight.ts:17-19', 'apps/web/src/components/token-span.tsx:453-455'],
  mobile: ['apps/mobile/lib/highlight.ts:17-19', 'apps/mobile/components/tokenized-text-spans.tsx:199,325,577'],
};

const TRANSLATION_HIGHLIGHT_SOURCES: Record<VisualStatePlatform, string[]> = {
  web: [
    'apps/web/src/components/text-action-panels.tsx:30-35',
    'apps/web/src/components/reader/sentence-highlight.tsx:94-99',
  ],
  mobile: [
    'apps/mobile/components/reader/AlignedTranslation.tsx:289',
    'apps/mobile/components/reader/PaginatedReader.tsx:1504',
  ],
};

const MUTED_TRANSLATION_SOURCES: Record<VisualStatePlatform, string[]> = {
  web: ['apps/web/src/components/text-action-menu.tsx:291,320'],
  mobile: [
    'apps/mobile/components/reader/AlignedTranslation.tsx:108',
    'apps/mobile/components/reader/PaginatedReader.tsx:1533,1551',
  ],
};

const SELECTED_TOKEN_SOURCES: Record<VisualStatePlatform, string[]> = {
  web: ['apps/web/src/components/token-span.tsx:453'],
  mobile: [
    'apps/mobile/components/tokenized-text-spans.tsx:165',
    'apps/mobile/components/tokenized-text-spans.tsx:197-201',
  ],
};

const NOTE_BADGE_SOURCES: Record<VisualStatePlatform, string> = {
  web: 'apps/web/src/components/note-popup.tsx:31-36',
  mobile: 'apps/mobile/components/TokenizedText.tsx:1933',
};

// ── Pairs ─────────────────────────────────────────────────────

function savedWordPair(platform: VisualStatePlatform, alpha: number): VisualStatePair {
  return {
    id: `saved-word-${platform}`,
    state: 'saved-word',
    label: `Saved word (${platform})`,
    platform,
    textSize: 'normal',
    foreground: token('foreground', 'text-foreground'),
    background: hex(
      '#fef08a',
      platform === 'web' ? 'bg-yellow-200/25' : 'bg-yellow-200/20',
      alpha,
    ),
    surface: token('background'),
    sources: [SAVED_WORD_SOURCES[platform]],
    renderedFontSizePx: 16,
  };
}

function highlightPair(
  platform: VisualStatePlatform,
  state: 'key-term' | 'translation-highlight',
): VisualStatePair {
  return {
    id: `${state}-${platform}`,
    state,
    label:
      state === 'key-term'
        ? `Key term (${platform})`
        : `Translation highlight (${platform})`,
    platform,
    textSize: 'normal',
    foreground: token('highlightForeground', 'text-highlight-foreground'),
    background: token('highlight', 'bg-highlight'),
    surface: token('background'),
    sources:
      state === 'key-term'
        ? KEY_TERM_SOURCES[platform]
        : TRANSLATION_HIGHLIGHT_SOURCES[platform],
    renderedFontSizePx: state === 'key-term' ? 16 : 14,
  };
}

function mutedTranslationPairs(platform: VisualStatePlatform): VisualStatePair[] {
  return MUTED_SURFACES.map((surface) => ({
    id: `muted-translation-${platform}-${surface}`,
    state: 'muted-translation',
    label:
      surface === 'background'
        ? `Muted translation (${platform})`
        : `Muted translation on ${surface} (${platform})`,
    platform,
    textSize: 'normal',
    foreground: token('mutedForeground', 'text-muted-foreground'),
    background: token(surface, surface === 'background' ? 'bg-background' : `bg-${surface}`),
    surface: token('background'),
    sources: MUTED_TRANSLATION_SOURCES[platform],
    renderedFontSizePx: 14,
  }));
}

function selectedTokenPair(platform: VisualStatePlatform): VisualStatePair {
  return {
    id: `selected-token-${platform}`,
    state: 'selected-token',
    label: `Selected token (${platform})`,
    platform,
    textSize: 'normal',
    foreground: token('primary', 'text-primary'),
    background: {
      ...token('primary', 'bg-primary/20'),
      alpha: 0.2,
    },
    surface: token('background'),
    sources: SELECTED_TOKEN_SOURCES[platform],
    renderedFontSizePx: 16,
  };
}

function noteBadgePair(
  platform: VisualStatePlatform,
  variant: 'solid' | 'muted',
): VisualStatePair {
  const palette = variant === 'solid' ? 'primary' : 'muted';
  return {
    id: `note-badge-${platform}-${variant}`,
    state: 'note-badge',
    label: `Note badge · ${variant} (${platform})`,
    platform,
    textSize: 'normal',
    foreground: token(
      variant === 'solid' ? 'primaryForeground' : 'mutedForeground',
      variant === 'solid' ? 'text-primary-foreground' : 'text-muted-foreground',
    ),
    background: token(palette, variant === 'solid' ? 'bg-primary' : 'bg-muted'),
    surface: token('background'),
    sources: [NOTE_BADGE_SOURCES[platform]],
    renderedFontSizePx: 10,
  };
}

const WEB_LEVEL_SOURCES = {
  solid: [
    'apps/web/src/lib/level-colors.ts:12-19',
    'apps/web/src/components/video/video-card.tsx:202-208',
  ],
  subtle: [
    'apps/web/src/lib/level-colors.ts:22-30',
    'apps/web/src/components/video/video-meta.tsx:94',
  ],
  pill: [
    'apps/web/src/lib/level-colors.ts:33-42',
    'apps/web/src/components/video/level-filter.tsx:59',
  ],
  grammar: ['apps/web/src/components/grammar/grammar-row.tsx:140-142'],
};

const MOBILE_LEVEL_SOURCES = {
  solid: [
    'apps/mobile/lib/level-colors.ts:6-12',
    'apps/mobile/components/video/VideoCard.tsx:157-163',
  ],
  pill: [
    'apps/mobile/lib/level-colors.ts:6-12',
    'apps/mobile/components/video/LevelFilter.tsx:58-66',
  ],
  grammar: ['apps/mobile/components/grammar/GrammarRow.tsx:90-94'],
};

function webLevelPairs(): VisualStatePair[] {
  const solid = WEB_LEVEL_SOLID.map<VisualStatePair>(({ level, color, className }) => ({
    id: `level-badge-solid-web-${level}`,
    state: 'level-badge',
    label: `Solid · level ${level} (web)`,
    platform: 'web',
    textSize: 'normal',
    foreground: token('primaryForeground', 'text-primary-foreground'),
    background: hex(color, className),
    surface: token('background'),
    sources: WEB_LEVEL_SOURCES.solid,
    renderedFontSizePx: 12,
  }));

  const subtle = WEB_LEVEL_SUBTLE.map<VisualStatePair>(
    ({ level, text, textClass, bg, bgClass }) => ({
      id: `level-badge-subtle-web-${level}`,
      state: 'level-badge',
      label: `Subtle · level ${level} (web)`,
      platform: 'web',
      textSize: 'normal',
      foreground: hex(text, textClass),
      background: hex(bg, bgClass, 0.1),
      surface: token('background'),
      sources: WEB_LEVEL_SOURCES.subtle,
      renderedFontSizePx: 12,
    }),
  );

  const pill = WEB_LEVEL_SOLID.map<VisualStatePair>(({ level, color, className }) => ({
    id: `level-badge-pill-web-${level}`,
    state: 'level-badge',
    label: `Pill · level ${level} (web)`,
    platform: 'web',
    textSize: 'normal',
    foreground: hex('#ffffff', 'data-[state=on]:text-white'),
    background: hex(color, `data-[state=on]:${className}`),
    surface: token('background'),
    sources: WEB_LEVEL_SOURCES.pill,
    renderedFontSizePx: 14,
  }));

  const grammar: VisualStatePair = {
    id: 'level-badge-muted-web-grammar',
    state: 'level-badge',
    label: 'Muted · grammar row (web)',
    platform: 'web',
    textSize: 'normal',
    foreground: token('mutedForeground', 'text-muted-foreground'),
    background: token('muted', 'bg-muted'),
    surface: token('background'),
    sources: WEB_LEVEL_SOURCES.grammar,
    renderedFontSizePx: 11,
  };

  return [...solid, ...subtle, ...pill, grammar];
}

function mobileLevelPairs(): VisualStatePair[] {
  const solid = MOBILE_LEVEL_SOLID.map<VisualStatePair>(({ level, color }) => ({
    id: `level-badge-solid-mobile-${level}`,
    state: 'level-badge',
    label: `Solid · level ${level} (mobile)`,
    platform: 'mobile',
    textSize: 'normal',
    foreground: token('primaryForeground', 'text-primary-foreground'),
    background: hex(color, `LEVEL_HEX_COLORS[${level}]`),
    surface: token('background'),
    sources: MOBILE_LEVEL_SOURCES.solid,
    renderedFontSizePx: 12,
  }));

  const pill = MOBILE_LEVEL_SOLID.map<VisualStatePair>(({ level, color }) => ({
    id: `level-badge-pill-mobile-${level}`,
    state: 'level-badge',
    label: `Pill · level ${level} (mobile)`,
    platform: 'mobile',
    textSize: 'normal',
    foreground: hex('#ffffff', 'text-white'),
    background: hex(color, `LEVEL_HEX_COLORS[${level}]`),
    surface: token('background'),
    sources: MOBILE_LEVEL_SOURCES.pill,
    renderedFontSizePx: 14,
  }));

  const grammar: VisualStatePair = {
    id: 'level-badge-muted-mobile-grammar',
    state: 'level-badge',
    label: 'Muted · grammar row (mobile)',
    platform: 'mobile',
    textSize: 'normal',
    foreground: token('mutedForeground', 'text-muted-foreground'),
    background: token('muted', 'bg-muted'),
    surface: token('background'),
    sources: MOBILE_LEVEL_SOURCES.grammar,
    renderedFontSizePx: 11,
  };

  return [...solid, ...pill, grammar];
}

export const VISUAL_STATE_PAIRS: readonly VisualStatePair[] = [
  savedWordPair('web', 0.25),
  savedWordPair('mobile', 0.2),
  highlightPair('web', 'key-term'),
  highlightPair('mobile', 'key-term'),
  highlightPair('web', 'translation-highlight'),
  highlightPair('mobile', 'translation-highlight'),
  ...mutedTranslationPairs('web'),
  ...mutedTranslationPairs('mobile'),
  ...webLevelPairs(),
  ...mobileLevelPairs(),
  selectedTokenPair('web'),
  selectedTokenPair('mobile'),
  noteBadgePair('web', 'solid'),
  noteBadgePair('web', 'muted'),
  noteBadgePair('mobile', 'solid'),
  noteBadgePair('mobile', 'muted'),
];

// ── Resolution ─────────────────────────────────────────────────

function resolveBaseColor(color: VisualColorSpec, theme: VisualTheme): Rgb {
  if (color.kind === 'token') {
    const palette = theme === 'light' ? lightSemantic : darkSemantic;
    return hslChannelsToRgb(palette[color.token]);
  }
  return parseHexColor(color.hex);
}

/**
 * Resolve one pair in a theme: composite a translucent background over its
 * surface, then a translucent foreground over that background, and compute
 * the WCAG ratio against the threshold for the pair's text category.
 */
export function resolveVisualPair(
  pair: VisualStatePair,
  theme: VisualTheme,
): ResolvedVisualPair {
  const surface = pair.surface ?? token('background');
  const surfaceRgb = resolveBaseColor(surface.color, theme);

  let background = resolveBaseColor(pair.background.color, theme);
  if (pair.background.alpha != null) {
    background = compositeOver(background, surfaceRgb, pair.background.alpha);
  }

  let foreground = resolveBaseColor(pair.foreground.color, theme);
  if (pair.foreground.alpha != null) {
    foreground = compositeOver(foreground, background, pair.foreground.alpha);
  }

  const ratio = contrastRatio(foreground, background);
  const required = requiredContrast(pair.textSize);
  return { foreground, background, ratio, required, passes: ratio >= required };
}

/** True when any layer of the pair comes from a raw color rather than a semantic token. */
export function pairUsesRawColor(pair: VisualStatePair): boolean {
  return [pair.foreground, pair.background, pair.surface].some(
    (layer) => layer != null && layer.color.kind !== 'token',
  );
}
