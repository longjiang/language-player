import { supportsHskScale, type LearningPathScale, DEFAULT_LEARNING_PATH_SCALE } from './learning-path';

/**
 * Learning Path milestones in code (SPEC-129, 2026-12-05 change).
 *
 * Exam names and URLs change rarely, so they live in this shared table instead
 * of the `exams` content table: the path works offline, and the names are i18n
 * keys rather than English rows. The DB `exams` table is untouched for Classic.
 */

export type LearningPathExamTitleKey =
  | 'exam.hsk_level'
  | 'exam.jlpt'
  | 'exam.cambridge';

export interface LearningPathExam {
  /** The `exams.level`-style key: `"1"`–`"6"`, `"7-9"`. */
  level: string;
  /** i18n key for the exam name. */
  titleKey: LearningPathExamTitleKey;
  /** Placeholders for `titleKey` (`level`, `year`, `name`). */
  titleValues: Record<string, string | number>;
  url: string;
}

interface ExamDefinition extends LearningPathExam {
  /** Base L2 code. */
  l2: string;
  /** HSK syllabus, for Chinese only. */
  scale?: 'hsk_2010' | 'hsk_2025';
}

const HSK_URL = 'http://www.chinesetest.cn/gosign.do?id=1&lid=0#';
const JLPT_URL = 'https://www.jlpt.jp/e/about/levelsummary.html';

function hskRow(level: string, year: number, scale: 'hsk_2010' | 'hsk_2025'): ExamDefinition {
  return {
    l2: 'zh',
    scale,
    level,
    titleKey: 'exam.hsk_level',
    titleValues: { level, year },
    url: HSK_URL,
  };
}

function jlptRow(level: string, jlptLevel: string): ExamDefinition {
  return {
    l2: 'ja',
    level,
    titleKey: 'exam.jlpt',
    titleValues: { level: jlptLevel },
    url: JLPT_URL,
  };
}

function cambridgeRow(level: string, name: string, url: string): ExamDefinition {
  return {
    l2: 'en',
    level,
    titleKey: 'exam.cambridge',
    titleValues: { name },
    url,
  };
}

export const LEARNING_PATH_EXAMS: readonly ExamDefinition[] = [
  // Modern Chinese — HSK 2025 (levels 1–6 plus the advanced 7–9 band).
  ...['1', '2', '3', '4', '5', '6'].map((level) => hskRow(level, 2025, 'hsk_2025')),
  hskRow('7-9', 2025, 'hsk_2025'),
  // Modern Chinese — HSK 2010 (levels 1–6; no level-7 exam).
  ...['1', '2', '3', '4', '5', '6'].map((level) => hskRow(level, 2010, 'hsk_2010')),
  // Japanese — JLPT.
  jlptRow('2', 'N5'),
  jlptRow('3', 'N4'),
  jlptRow('4', 'N3'),
  jlptRow('5', 'N2'),
  jlptRow('6', 'N1'),
  // English — Cambridge (the exams Classic listed for levels 2–7).
  cambridgeRow('2', 'A1 Movers Test', 'https://www.cambridgeenglish.org/exams-and-tests/movers/'),
  cambridgeRow('3', 'A2 Key Exam', 'https://www.cambridgeenglish.org/exams-and-tests/key/'),
  cambridgeRow('4', 'B1 Preliminary Exam', 'https://www.cambridgeenglish.org/exams-and-tests/preliminary/'),
  cambridgeRow('5', 'B2 First Exam', 'https://www.cambridgeenglish.org/exams-and-tests/first/'),
  cambridgeRow('6', 'C1 Advanced Test', 'https://www.cambridgeenglish.org/exams-and-tests/advanced/'),
  cambridgeRow('7', 'C2 Proficiency Exam', 'https://www.cambridgeenglish.org/exams-and-tests/proficiency/'),
];

function base(l2: string): string {
  return (l2 || '').split('-')[0]!.toLowerCase();
}

/**
 * The exam level a stop maps to, or `null` when the scale has no exam there
 * (HSK 2010 has no level-7 exam).
 */
export function learningPathExamLevel(
  l2: string,
  numeric: number,
  scale: LearningPathScale = DEFAULT_LEARNING_PATH_SCALE,
): string | null {
  if (supportsHskScale(l2) && numeric === 7) {
    return scale === '2010' ? null : '7-9';
  }
  return String(numeric);
}

/** The milestone definition for one stop, or null when there is none. */
export function learningPathExamForStop(
  l2: string,
  numeric: number,
  scale: LearningPathScale = DEFAULT_LEARNING_PATH_SCALE,
): LearningPathExam | null {
  const level = learningPathExamLevel(l2, numeric, scale);
  if (level === null) return null;
  const code = base(l2);
  const scaleId = supportsHskScale(l2)
    ? scale === '2010'
      ? 'hsk_2010'
      : 'hsk_2025'
    : undefined;
  const definition = LEARNING_PATH_EXAMS.find(
    (exam) =>
      exam.l2 === code &&
      exam.level === level &&
      (scaleId === undefined ? exam.scale === undefined : exam.scale === scaleId),
  );
  if (!definition) return null;
  return {
    level: definition.level,
    titleKey: definition.titleKey,
    titleValues: definition.titleValues,
    url: definition.url,
  };
}
