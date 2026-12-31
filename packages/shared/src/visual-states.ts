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
  'dashboard',
  'color',
  'text-states',
  'typography',
  'controls',
] as const;

export type DesignWorkbenchSectionId =
  (typeof DESIGN_WORKBENCH_SECTIONS)[number];

export const DESIGN_WORKBENCH_LABELS = {
  dashboard: 'title.dashboard',
  color: 'label.color',
  'text-states': 'label.text_states',
  typography: 'label.typography',
  controls: 'label.controls',
} as const satisfies Record<DesignWorkbenchSectionId, string>;

/** Button specimen order for the Workbench Controls section (SPEC-142 Task 7). */
export const DESIGN_WORKBENCH_BUTTON_VARIANTS = [
  'default',
  'destructive',
  'outline',
  'secondary',
  'ghost',
  'link',
] as const;

export const DESIGN_WORKBENCH_BUTTON_SIZES = [
  'xs',
  'sm',
  'lg',
  'icon',
] as const;

export type VisualStateId =
  | 'saved-word'
  | 'key-term'
  | 'translation-highlight'
  | 'muted-translation'
  | 'level-badge'
  | 'selected-token'
  | 'note-badge'
  | 'control-interaction';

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
    description: 'The matched term (or hovered sentence) in a translation, using the same foreground-only purple.',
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
  {
    id: 'control-interaction',
    label: 'Control and linked-card interaction',
    description: 'Neutral hover/press text pairs and content-card surface pairs, in both themes.',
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
  'control-interaction': 'label.controls',
} as const satisfies Record<VisualStateId, string>;

/** A semantic token (theme-resolved) or a raw color literal from the current classes. */
export type VisualColorSpec =
  | { kind: 'token'; token: keyof SemanticColors; darkToken?: keyof SemanticColors }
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

/** Japanese ruby specimen for the Typography section (reader leading). */
export const VISUAL_RUBY_SAMPLE = {
  lang: 'ja',
  text: '日本語',
  reading: 'にほんご',
} as const;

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

function tokenWithAlpha(
  name: keyof SemanticColors,
  alpha: number,
  asClass?: string,
): VisualColorLayer {
  return { ...token(name, asClass), alpha };
}

const LEVELS = [1, 2, 3, 4, 5, 6, 7] as const;
const LEVEL_TOKEN = {
  1: 'level1',
  2: 'level2',
  3: 'level3',
  4: 'level4',
  5: 'level5',
  6: 'level6',
  7: 'level7',
} as const satisfies Record<(typeof LEVELS)[number], keyof SemanticColors>;
const LEVEL_TEXT_TOKEN = {
  1: 'level1Text',
  2: 'level2Text',
  3: 'level3Text',
  4: 'level4Text',
  5: 'level5Text',
  6: 'level6Text',
  7: 'level7Text',
} as const satisfies Record<(typeof LEVELS)[number], keyof SemanticColors>;

// Solid badges and active level-filter pills share `levelN` +
// `primary-foreground`; the pill shape is a layout variant, so the palette is
// audited once under solid (SPEC-142 Task 8).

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
    'apps/mobile/components/tokenized-text-spans.tsx:198,324,568',
    'apps/mobile/components/TokenizedText.tsx:1762-1773',
  ],
};

const NOTE_BADGE_SOURCES: Record<VisualStatePlatform, string> = {
  web: 'apps/web/src/components/note-popup.tsx:31-36',
  mobile: 'apps/mobile/components/TokenizedText.tsx:1934',
};

// ── Pairs ─────────────────────────────────────────────────────

function savedWordPair(platform: VisualStatePlatform): VisualStatePair {
  return {
    id: `saved-word-${platform}`,
    state: 'saved-word',
    label: `Saved word (${platform})`,
    platform,
    textSize: 'normal',
    foreground: token('foreground', 'text-foreground'),
    background: token('savedWord', 'bg-saved-word'),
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
    background: token('background'),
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
    foreground: token('highlightForeground', 'text-highlight-foreground'),
    background: tokenWithAlpha('primary', 0.2, 'bg-primary/20'),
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
    'apps/web/src/lib/level-colors.ts:14-22',
    'apps/web/src/components/video/video-card.tsx:146,205',
  ],
  subtle: [
    'apps/web/src/lib/level-colors.ts:25-34',
    'apps/web/src/components/video/video-meta.tsx:94',
  ],
  grammar: ['apps/web/src/components/grammar/grammar-row.tsx:140-143'],
};

const MOBILE_LEVEL_SOURCES = {
  solid: [
    'apps/mobile/lib/level-colors.ts:12-20',
    'apps/mobile/components/video/VideoCard.tsx:160,217',
  ],
  subtle: [
    'apps/mobile/lib/level-colors.ts:22-65',
    'apps/mobile/components/video/VideoMeta.tsx:130-135',
  ],
  grammar: ['apps/mobile/components/grammar/GrammarRow.tsx:88-91'],
};

function webLevelPairs(): VisualStatePair[] {
  const solid = LEVELS.map<VisualStatePair>((level) => ({
    id: `level-badge-solid-web-${level}`,
    state: 'level-badge',
    label: `Solid · level ${level} (web)`,
    platform: 'web',
    textSize: 'normal',
    foreground: token('primaryForeground', 'text-primary-foreground'),
    background: token(LEVEL_TOKEN[level], `bg-level${level}`),
    surface: token('background'),
    sources: WEB_LEVEL_SOURCES.solid,
    renderedFontSizePx: 12,
  }));

  const subtle = LEVELS.map<VisualStatePair>((level) => ({
    id: `level-badge-subtle-web-${level}`,
    state: 'level-badge',
    label: `Subtle · level ${level} (web)`,
    platform: 'web',
    textSize: 'normal',
    foreground: token(LEVEL_TEXT_TOKEN[level], `text-level${level}-text`),
    background: tokenWithAlpha(
      LEVEL_TOKEN[level],
      0.1,
      `bg-level${level}/10`,
    ),
    surface: token('background'),
    sources: WEB_LEVEL_SOURCES.subtle,
    renderedFontSizePx: 12,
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

  return [...solid, ...subtle, grammar];
}

function mobileLevelPairs(): VisualStatePair[] {
  const solid = LEVELS.map<VisualStatePair>((level) => ({
    id: `level-badge-solid-mobile-${level}`,
    state: 'level-badge',
    label: `Solid · level ${level} (mobile)`,
    platform: 'mobile',
    textSize: 'normal',
    foreground: token('primaryForeground', 'text-primary-foreground'),
    background: token(LEVEL_TOKEN[level], `bg-level${level}`),
    surface: token('background'),
    sources: MOBILE_LEVEL_SOURCES.solid,
    renderedFontSizePx: 12,
  }));

  const subtle = LEVELS.map<VisualStatePair>((level) => ({
    id: `level-badge-subtle-mobile-${level}`,
    state: 'level-badge',
    label: `Subtle · level ${level} (mobile)`,
    platform: 'mobile',
    textSize: 'normal',
    foreground: token(LEVEL_TEXT_TOKEN[level], `text-level${level}-text`),
    background: tokenWithAlpha(
      LEVEL_TOKEN[level],
      0.1,
      `bg-level${level}/10`,
    ),
    surface: token('background'),
    sources: MOBILE_LEVEL_SOURCES.subtle,
    renderedFontSizePx: 12,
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

  return [...solid, ...subtle, grammar];
}

// Test the selected edge against both sides, separately from label contrast.
// The accent fill remains orange in dark mode, so its ink stays dark too.
function selectionPairs(platform: VisualStatePlatform): VisualStatePair[] {
  const root = platform === 'web' ? 'apps/web/src/components' : 'apps/mobile/components';
  const picker = platform === 'web' ? 'language-picker-narrow' : 'LanguagePickerNarrow';
  const pairs: [string, string, VisualColorLayer, keyof SemanticColors, ContrastTextKind][] = [
    ['segment', 'Selected segment', token('highlightForeground'), 'card', 'normal'],
    ['field', 'Field and button edge', tokenWithAlpha('mutedForeground', 0.8, 'border-muted-foreground/80'), 'background', 'non-text'],
    ['edge', 'Selection edge', token('highlightForeground'), 'muted', 'non-text'],
    ['focus', 'Focus on canvas', token('highlightForeground'), 'background', 'non-text'],
    ['inactive', 'Inactive label', token('mutedForeground'), 'muted', 'normal'],
    ['l1', 'L1 selection', token('primaryForeground'), 'primary', 'normal'],
    ['l2', 'L2 selection', {
      color: { kind: 'token', token: 'foreground', darkToken: 'background' },
      asClass: 'text-foreground dark:text-background',
    }, 'accent', 'normal'],
  ];
  const result = pairs.map<VisualStatePair>(([id, label, foreground, surface, textSize]) => ({
    id: `selection-${id}-${platform}`, label, platform, textSize, foreground,
    state: 'control-interaction',
    background: token(surface, `bg-${surface}`),
    sources: [`${root}/ui/presentation.ts`, id === 'field' ? `${root}/ui/button.tsx` : `${root}/${picker}.tsx`],
  }));
  result.push({
    id: `destructive-button-${platform}`, label: 'Destructive button', platform,
    state: 'control-interaction', textSize: 'normal',
    foreground: token('destructiveForeground', 'text-destructive-foreground'),
    background: { color: { kind: 'token', token: 'foreground', darkToken: 'background' }, alpha: 0.2, asClass: 'bg-destructive' },
    surface: token('destructive'),
    sources: [`${root}/ui/button.tsx`],
  });
  return result;
}

function interactionPairs(platform: VisualStatePlatform): VisualStatePair[] {
  const controls = platform === 'web' ? 'apps/web/src/components/ui/button.tsx' : 'apps/mobile/components/ui/button.tsx';
  const cards = platform === 'web' ? 'apps/web/src/components/design/controls-section.tsx' : 'apps/mobile/components/design/controls-section.tsx';
  const variants = [
    ['control-text', 'Control · main text', 'foreground', 'muted', controls],
    ['control-highlight', 'Control · highlighted text', 'highlightForeground', 'muted', cards],
    ['card-text', 'Card · main text', 'foreground', 'card', cards],
    ['card-muted', 'Card · supporting text', 'mutedForeground', 'card', cards],
  ] as const;
  return variants.map(([id, label, fg, bg, source]) => ({
    id: `interaction-${id}-${platform}`,
    state: 'control-interaction',
    label: `${label} (${platform})`,
    platform,
    textSize: 'normal',
    foreground: token(fg, fg === 'highlightForeground' ? 'text-highlight-foreground' : fg === 'mutedForeground' ? 'text-muted-foreground' : 'text-foreground'),
    background: token(bg, bg === 'muted' ? 'bg-muted' : 'bg-card'),
    sources: [source],
    renderedFontSizePx: 14,
  }));
}

export const VISUAL_STATE_PAIRS: readonly VisualStatePair[] = [
  savedWordPair('web'),
  savedWordPair('mobile'),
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
  ...selectionPairs('web'),
  ...selectionPairs('mobile'),
  ...interactionPairs('web'),
  ...interactionPairs('mobile'),
];

// ── Resolution ─────────────────────────────────────────────────

function resolveBaseColor(color: VisualColorSpec, theme: VisualTheme): Rgb {
  if (color.kind === 'token') {
    const palette = theme === 'light' ? lightSemantic : darkSemantic;
    return hslChannelsToRgb(palette[theme === 'dark' && color.darkToken ? color.darkToken : color.token]);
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
