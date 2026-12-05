import { LEVEL_HEX_COLORS, SCALES, getLevelLabelWithFallback, primaryScale } from './levels';
import type { ScaleId } from './types';
import {
  DEFAULT_FSI_WEEKS,
  FSI_HOURS_PER_WEEK,
  FSI_WEEKS_BY_L2,
} from './learning-path-hours';

/**
 * Learning Path (SPEC-129) — shared hours, labels and the seven-stop route.
 *
 * The hour model is derived from the FSI findings documented in the spec:
 *
 *   C1 hours   = FSI weeks × 35        (4 class + 3 independent hours a day, 5 days)
 *   base hours = C1 hours / 2          (the C1 stage)
 *   stage n    = base × [1/16, 1/16, 1/8, 1/4, 1/2, 1, 2]
 *
 * Stop 7 (C2) doubles the C1 stage; that is an extrapolation, not an FSI
 * figure. Displayed ranges round to one significant digit (D8).
 */

export type LearningPathScale = '2025' | '2010';

export const LEARNING_PATH_SCALES: readonly LearningPathScale[] = ['2025', '2010'];

export const DEFAULT_LEARNING_PATH_SCALE: LearningPathScale = '2025';

/** Base language code ("zh-Hant" → "zh"). */
function base(l2: string): string {
  return (l2 || '').split('-')[0]!.toLowerCase();
}

/** The HSK 2025 / HSK 2010 switch exists for modern Chinese only. */
export function supportsHskScale(l2: string): boolean {
  return base(l2) === 'zh';
}

export function isLearningPathScale(value: string | null | undefined): value is LearningPathScale {
  return value === '2025' || value === '2010';
}

/** The scale a stop's label is drawn from. Non-Chinese L2s ignore `scale`. */
export function learningPathScaleId(
  l2: string,
  scale: LearningPathScale = DEFAULT_LEARNING_PATH_SCALE,
): ScaleId {
  if (supportsHskScale(l2)) return scale === '2010' ? 'hsk_2010' : 'hsk_2025';
  return primaryScale(l2);
}

/**
 * A stop's exam label: `HSK 3 (2025)`, `HSK 3 (2010)`, `C2` (the 2010 seventh
 * stop), `JLPT N5`, `IELTS 6.5`, or a bare CEFR label (`B1`). The year is only
 * appended for Chinese, and only when the level came from an HSK scale.
 */
export function learningPathLevelLabel(
  l2: string,
  numeric: number,
  scale: LearningPathScale = DEFAULT_LEARNING_PATH_SCALE,
): string {
  const scaleId = learningPathScaleId(l2, scale);
  const { label, prefix, sourceScaleId } = getLevelLabelWithFallback(numeric, scaleId);
  const prefixed = sourceScaleId === 'cefr' ? label : `${prefix} ${label}`;
  const isHsk = sourceScaleId === 'hsk_2010' || sourceScaleId === 'hsk_2025';
  const year = supportsHskScale(l2) && isHsk ? ` (${SCALES[sourceScaleId].version})` : '';
  return `${prefixed}${year}`;
}

/** FSI weeks for the L2 (Category III when it has no row). */
export function learningPathFsiWeeks(l2: string): number {
  return FSI_WEEKS_BY_L2[base(l2)] ?? DEFAULT_FSI_WEEKS;
}

/** Hours to CEFR C1 (the FSI endpoint), from weeks × 35. */
export function learningPathC1Hours(l2: string): number {
  return learningPathFsiWeeks(l2) * FSI_HOURS_PER_WEEK;
}

/** The stage-6 (C1) anchor: half of the C1 hours. */
export function learningPathBaseHours(l2: string): number {
  return learningPathC1Hours(l2) / 2;
}

/** Stage multipliers by 1-based stop number. */
const STAGE_MULTIPLIERS = [1 / 16, 1 / 16, 1 / 8, 1 / 4, 1 / 2, 1, 2] as const;

/** Unrounded hours for one stop (the estimate before any display rounding). */
export function learningPathStageHours(l2: string, numeric: number): number {
  const multiplier = STAGE_MULTIPLIERS[numeric - 1];
  if (multiplier === undefined) throw new RangeError(`Stop must be 1–7, got ${numeric}`);
  return learningPathBaseHours(l2) * multiplier;
}

/** The point estimate shown in the activity split (Classic's ceil-to-10). */
export function learningPathPointHours(l2: string, numeric: number): number {
  return Math.ceil(learningPathStageHours(l2, numeric) / 10) * 10;
}

export interface HoursRange {
  low: number;
  high: number;
}

/** Round to one significant digit (SPEC-129 D8). */
export function roundToSignificantDigit(value: number): number {
  const magnitude = 10 ** Math.floor(Math.log10(value));
  return Math.round(value / magnitude) * magnitude;
}

/**
 * The one-significant-digit range around an hour estimate. The lower bound is
 * floored at half the digit's place so a 100-hour stop reads 50–200, not 0–200.
 */
export function hoursRange(value: number): HoursRange {
  const rounded = roundToSignificantDigit(value);
  const step = 10 ** Math.floor(Math.log10(rounded));
  return {
    low: Math.max(rounded - step, step / 2),
    high: rounded + step,
  };
}

export function learningPathStageRange(l2: string, numeric: number): HoursRange {
  return hoursRange(learningPathStageHours(l2, numeric));
}

/** Zero-to-mastery hours: 4 × the base (stops 1–6 plus the C2 doubling). */
export function learningPathTotalHours(l2: string): number {
  return learningPathBaseHours(l2) * 4;
}

export function learningPathTotalRange(l2: string): HoursRange {
  return hoursRange(learningPathTotalHours(l2));
}

export interface LearningPathActivities {
  vocabulary: number;
  conversation: number;
  input: number;
}

/**
 * Classic's split of the stop's point estimate. Vocabulary is half the stage
 * for the first two stops, then decays by 0.7 per stop; conversation matches
 * vocabulary after stop 2 and is half of it before; input is the remainder.
 */
export function learningPathActivityHours(
  l2: string,
  numeric: number,
): LearningPathActivities {
  const point = learningPathPointHours(l2, numeric);
  let vocabulary = Math.ceil((point * 0.5) / 10) * 10;
  if (numeric >= 3) {
    vocabulary = Math.ceil((vocabulary * Math.pow(0.7, numeric - 2)) / 10) * 10;
  }
  const conversation = numeric <= 2 ? Math.ceil(vocabulary / 2) : vocabulary;
  return {
    vocabulary,
    conversation,
    input: point - vocabulary - conversation,
  };
}

export interface LearningPathStop {
  /** 1–7. */
  numeric: number;
  /** `HSK 3 (2025)`, `C2`, `JLPT N5`, `B1`. */
  label: string;
  /** Classic's rounded display value (the activity split's base). */
  pointHours: number;
  /** One-significant-digit display range. */
  range: HoursRange;
  activities: LearningPathActivities;
  /** Canonical level colour (`LEVEL_HEX_COLORS`). */
  hexColor: string;
}

/** The seven stops for an L2. `scale` only affects Chinese labels. */
export function learningPathStops(
  l2: string,
  scale: LearningPathScale = DEFAULT_LEARNING_PATH_SCALE,
): LearningPathStop[] {
  return [1, 2, 3, 4, 5, 6, 7].map((numeric) => ({
    numeric,
    label: learningPathLevelLabel(l2, numeric, scale),
    pointHours: learningPathPointHours(l2, numeric),
    range: learningPathStageRange(l2, numeric),
    activities: learningPathActivityHours(l2, numeric),
    hexColor: LEVEL_HEX_COLORS[numeric] ?? '#6b7280',
  }));
}

/**
 * The `exams.level` value a stop's milestone comes from, or `null` when the
 * scale has no exam for that stop (HSK 2010 has no level-7 exam).
 */
export function learningPathExamLevel(
  l2: string,
  numeric: number,
  scale: LearningPathScale = DEFAULT_LEARNING_PATH_SCALE,
): string | null {
  if (supportsHskScale(l2)) {
    if (numeric === 7) return scale === '2010' ? null : '7-9';
  }
  return String(numeric);
}

export interface LearningPathExam {
  level: string;
  title: string;
  url: string;
}

/**
 * The query string for the exams content API (`/content/exams`). Chinese is
 * scoped to one syllabus; every other L2 has a single exam set.
 */
export function learningPathExamsQuery(
  l2: string,
  scale: LearningPathScale = DEFAULT_LEARNING_PATH_SCALE,
): string {
  const params = [`filter[l2][eq]=${encodeURIComponent(base(l2))}`, 'limit=100'];
  if (supportsHskScale(l2)) {
    params.push(`filter[scale][eq]=${scale === '2010' ? 'hsk_2010' : 'hsk_2025'}`);
  }
  return `?${params.join('&')}`;
}

/** Validate the content API's `{ data: [...] }` shape without trusting it. */
export function parseLearningPathExams(payload: unknown): LearningPathExam[] {
  if (!payload || typeof payload !== 'object') return [];
  const data = (payload as { data?: unknown }).data;
  if (!Array.isArray(data)) return [];
  const exams: LearningPathExam[] = [];
  for (const row of data) {
    if (!row || typeof row !== 'object') continue;
    const { level, title, url } = row as Record<string, unknown>;
    if (typeof level !== 'string' || typeof title !== 'string') continue;
    if (typeof url !== 'string' || !url.startsWith('http')) continue;
    exams.push({ level, title, url });
  }
  return exams;
}

/** The milestone for one stop, or null when the scale has no exam there. */
export function learningPathExamForStop(
  exams: LearningPathExam[],
  l2: string,
  numeric: number,
  scale: LearningPathScale = DEFAULT_LEARNING_PATH_SCALE,
): LearningPathExam | null {
  const level = learningPathExamLevel(l2, numeric, scale);
  if (level === null) return null;
  return exams.find((exam) => exam.level === level) ?? null;
}
