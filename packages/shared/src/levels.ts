import type { ProficiencyLevel, ScaleId } from './types';

// ── Legacy 1–7 rail palette (Classic HSK colours) ──
//
// These hex fills remain for the learning-path rail/dots, dictionary entry
// cards (via formatProficiencyLevel), and the Chrome extension's dictionary
// cards. Semantic level *badges* and filter pills use the theme-aware
// `level1`–`level7` / `level1Text`–`level7Text` tokens in tokens.ts
// (SPEC-142; see ADR-0011 § Level badge palette).

export const LEVEL_HEX_COLORS: Record<number, string> = {
  1: '#f8b51e',  // HSK 1 — gold
  2: '#267f94',  // HSK 2 — teal
  3: '#fd4f1c',  // HSK 3 — orange-red
  4: '#bb1718',  // HSK 4 — dark red
  5: '#1b3e76',  // HSK 5 — navy
  6: '#6a3669',  // HSK 6 — purple
  7: '#10b981',  // emerald-500
};

/**
 * Text-friendly level colours (Classic's `.levelN` / `[data-level]` palette).
 *
 * The rail colours above are tuned for fills; these brighter variants are
 * tuned for coloured text on a dark background (HSK 5 is the clearest case: the
 * rail navy would be unreadable as heading text). They are used for the
 * learning-path stop headings, not for semantic level badges.
 */
export const LEVEL_TEXT_HEX_COLORS: Record<number, string> = {
  1: '#eeb42d',  // gold
  2: '#1e7e94',  // teal
  3: '#fa6234',  // orange
  4: '#ec3333',  // red
  5: '#2c6acd',  // blue
  6: '#9d5add',  // purple
  7: '#28a745',  // green
};

// ── Scale Registry ────────────────────────────

export interface ScaleMeta {
  id: ScaleId;
  shortPrefix: string;   // "HSK", "CEFR", "JLPT"
  longPrefix: string;    // "HSK (2010)", "CEFR"
  /** Year/version qualifier for frameworks with revisions users care about
   *  (HSK 2010 vs HSK 2025). Absent for unversioned scales. */
  version?: string;
  /** 1–7 numeric → scale-specific label. e.g., cefr: 3 → "A2", hsk_2010: 3 → "3" */
  labels: Record<number, string>;
}

export const SCALES: Record<ScaleId, ScaleMeta> = {
  hsk_2010: {
    id: 'hsk_2010',
    shortPrefix: 'HSK',
    longPrefix: 'HSK (2010)',
    version: '2010',
    labels: { 1: '1', 2: '2', 3: '3', 4: '4', 5: '5', 6: '6' },
  },
  hsk_2025: {
    id: 'hsk_2025',
    shortPrefix: 'HSK',
    longPrefix: 'HSK (2025)',
    version: '2025',
    labels: { 1: '1', 2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7-9' },
  },
  cefr: {
    id: 'cefr',
    shortPrefix: 'CEFR',
    longPrefix: 'CEFR',
    labels: { 1: 'Pre-A1', 2: 'A1', 3: 'A2', 4: 'B1', 5: 'B2', 6: 'C1', 7: 'C2' },
  },
  jlpt: {
    id: 'jlpt',
    shortPrefix: 'JLPT',
    longPrefix: 'JLPT',
    labels: { 1: 'Pre-N5', 2: 'N5', 3: 'N4', 4: 'N3', 5: 'N2', 6: 'N1' },
  },
  topik: {
    id: 'topik',
    shortPrefix: 'TOPIK',
    longPrefix: 'TOPIK',
    labels: { 1: 'Pre-1', 2: '1', 3: '2', 4: '3', 5: '4', 6: '5', 7: '6' },
  },
  ielts: {
    id: 'ielts',
    shortPrefix: 'IELTS',
    longPrefix: 'IELTS',
    labels: { 1: '1', 2: '2', 3: '3.5', 4: '5', 5: '6.5', 6: '8', 7: '9' },
  },
};

// ── Derived reverse lookup (built once lazily) ──

const _reverseLabelCache = new Map<ScaleId, Map<string, number>>();

function _reverseLabels(scale: ScaleMeta): Map<string, number> {
  let cached = _reverseLabelCache.get(scale.id);
  if (!cached) {
    cached = new Map<string, number>();
    for (const [numStr, label] of Object.entries(scale.labels)) {
      cached.set(label, Number(numStr));
    }
    _reverseLabelCache.set(scale.id, cached);
  }
  return cached;
}

// ── Public API ────────────────────────────────

export interface FormattedLevel {
  /** "HSK 3", "B1", "N4" */
  short: string;
  /** "HSK (2010) 3", "CEFR B1", "JLPT N4" */
  long: string;
  /** Universal 1–7, or undefined if unrecognized */
  numeric: number | undefined;
  /** Hex color from LEVEL_HEX_COLORS[numeric], or gray fallback */
  hexColor: string;
}

/** Format a proficiency level for display.
 *  Accepts `{ scale, value }` with optional `numeric` — `numeric` is
 *  derived from the scale+value pair if not provided. */
export function formatLevel(level: { scale: string; value: number | string; numeric?: number }): FormattedLevel {
  const scale = SCALES[level.scale as ScaleId];
  const valueStr = String(level.value);

  if (!scale) {
    return {
      short: valueStr,
      long: `${level.scale}: ${valueStr}`,
      numeric: undefined,
      hexColor: '#6b7280',
    };
  }

  const numeric = level.numeric ?? _reverseLabels(scale).get(valueStr);

  return {
    short: `${scale.shortPrefix} ${level.value}`,
    long: `${scale.longPrefix} ${level.value}`,
    numeric,
    hexColor: numeric ? (LEVEL_HEX_COLORS[numeric] ?? '#6b7280') : '#6b7280',
  };
}

/** Format a 1–7 numeric level for a given scale (primary direction — DB → display). */
export function formatNumericLevel(numeric: number, scaleId: ScaleId): FormattedLevel {
  const { label, prefix, sourceScaleId } = getLevelLabelWithFallback(numeric, scaleId);
  const scale = SCALES[sourceScaleId];

  return {
    short: `${prefix} ${label}`,
    long: `${scale?.longPrefix ?? 'CEFR'} ${label}`,
    numeric,
    hexColor: LEVEL_HEX_COLORS[numeric] ?? '#6b7280',
  };
}

/**
 * Format a proficiency level honoring its OWN scale, so the badge shows what
 * the level actually is (e.g. `{ scale: 'cefr', value: 'B2' }` → "CEFR B2",
 * `{ scale: 'hsk_2025', value: 3 }` → "HSK:2025 3" — including the HSK
 * year/version). If the level's scale isn't a known scale, `fallbackScaleId`
 * is used (pass `primaryScale(l2Code)`).
 */
export function formatProficiencyLevel(
  level: { scale: string; value: number | string; numeric?: number },
  fallbackScaleId: ScaleId = 'cefr',
): FormattedLevel {
  const known = SCALES[level.scale as ScaleId];
  const scaleId: ScaleId = known ? (level.scale as ScaleId) : fallbackScaleId;
  const numeric = level.numeric ?? _reverseLabels(SCALES[scaleId]).get(String(level.value));
  const { label, prefix, sourceScaleId } = getLevelLabelWithFallback(numeric ?? 0, scaleId);
  const version = scaleId === 'hsk_2010' && sourceScaleId === 'hsk_2025' ? SCALES.hsk_2025.version : known?.version;
  return {
    short: version ? `${prefix}:${version} ${label}` : `${prefix} ${label}`,
    long: `${SCALES[sourceScaleId].longPrefix} ${label}`,
    numeric,
    hexColor: numeric ? (LEVEL_HEX_COLORS[numeric] ?? '#6b7280') : '#6b7280',
  };
}

/** Whether a level uses an HSK scale (any version). */
export function isHskScale(scale: string): boolean {
  return scale === 'hsk_2010' || scale === 'hsk_2025';
}

/** Lower-cased base subtag (zh-Hans → zh, lzh → lzh). */
function baseL2(l2Code: string): string {
  return l2Code.split('-')[0]!.toLowerCase();
}

/** L2s whose difficulty is graded with the Chinese HSK scales. Literary
 *  Chinese (lzh) is dictionary- and level-backed by CEDICT just like zh. */
function isChineseL2(base: string): boolean {
  return base === 'zh' || base === 'lzh';
}

/**
 * Whether a level should be shown for the given L2. Chinese shows only HSK
 * levels (old + new HSK); every other language shows all level scales.
 * Handles BCP 47 subtags (zh-Hans → zh) and treats Literary Chinese (lzh) as
 * Chinese: it is served by the same CEDICT/HSK data as zh.
 */
export function shouldShowLevel(level: { scale: string }, l2Code: string): boolean {
  const base = baseL2(l2Code);
  return !isChineseL2(base) || isHskScale(level.scale);
}

/**
 * Get the display label for a numeric level (1–7) in a given scale.
 *
 * If the scale does not have a label for this level, use HSK 2025 for
 * Chinese level 7 (HSK 2010 has no seventh exam), otherwise fall back to CEFR. This ensures every language shows all 7 levels — even when the
 * primary exam only covers a subset (e.g. JLPT only has N5–N1 → levels 2–6,
 * so level 7 shows "C2").
 *
 * @returns `{ label, prefix, sourceScaleId }` — sourceScaleId is the scale
 *   that actually provided the label (may differ from scaleId on fallback).
 */
export function getLevelLabelWithFallback(
  numeric: number,
  scaleId: ScaleId,
): { label: string; prefix: string; sourceScaleId: ScaleId } {
  const scale = SCALES[scaleId];
  const label = scale?.labels[numeric];

  if (label !== undefined) {
    return { label, prefix: scale.shortPrefix, sourceScaleId: scaleId };
  }

  // Chinese always displays the seventh proficiency band as HSK 7-9.
  // Keep the old HSK 2010 roster and scale metadata at six levels.
  if (scaleId === 'hsk_2010' && numeric === 7) {
    const currentHsk = SCALES.hsk_2025;
    return { label: currentHsk.labels[7]!, prefix: currentHsk.shortPrefix, sourceScaleId: 'hsk_2025' };
  }

  // Fall back to CEFR
  const cefrScale = SCALES.cefr;
  const cefrLabel = cefrScale.labels[numeric];
  if (cefrLabel !== undefined) {
    return { label: cefrLabel, prefix: cefrScale.shortPrefix, sourceScaleId: 'cefr' };
  }

  // Ultimate fallback (should never happen for valid 1–7)
  return { label: String(numeric), prefix: 'Level', sourceScaleId: 'cefr' };
}

/** Which scale is the primary exam for a given language? */
export function primaryScale(l2Code: string): ScaleId {
  const base = baseL2(l2Code);
  if (isChineseL2(base)) return 'hsk_2010';
  if (base === 'ja') return 'jlpt';
  if (base === 'ko') return 'topik';
  if (base === 'en') return 'ielts';
  return 'cefr';
}

/** Read the learner's explicitly stored level values from a progress snapshot. */
export function storedLanguageLevels(store: unknown): Record<string, number> {
  if (!store || typeof store !== 'object' || Array.isArray(store)) return {};
  const result: Record<string, number> = Object.create(null);
  for (const [code, entry] of Object.entries(store)) {
    const raw = entry?.level;
    if (typeof raw !== 'number' && typeof raw !== 'string') continue;
    const level = Number(raw);
    if (Number.isInteger(level) && level >= 1 && level <= 7) result[code] = level;
  }
  return result;
}

/** Compact level label for a learner's L2 switcher row (not a dictionary proficiency). */
export function switcherLevelLabel(level: number, l2Code: string): string {
  const { label, prefix, sourceScaleId } = getLevelLabelWithFallback(level, primaryScale(l2Code));
  return sourceScaleId === 'cefr' || sourceScaleId === 'jlpt' ? label : prefix + " " + label;
}

/** A server null is an explicit absence, not a cue to revive stale local data. */
export function mergeStoredLevel(cloud: unknown, local: unknown): number | null | undefined {
  if (cloud === null) return null;
  const valid = (raw: unknown): number | undefined => {
    if (typeof raw !== 'string' && typeof raw !== 'number') return undefined;
    const n = Number(raw);
    return Number.isInteger(n) && n >= 1 && n <= 7 ? n : undefined;
  };
  return valid(cloud) ?? (local === null ? null : valid(local));
}
