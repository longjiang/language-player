import { describe, expect, it } from 'vitest';

import {
  LEARNING_PATH_EXAMS,
  learningPathExamForStop,
  learningPathExamLevel,
} from './learning-path-exams';

describe('learning path exams in code', () => {
  it('maps stops to the exam level, with no 2010 level-7 exam', () => {
    expect(learningPathExamLevel('zh', 3, '2025')).toBe('3');
    expect(learningPathExamLevel('zh', 7, '2025')).toBe('7-9');
    expect(learningPathExamLevel('zh', 7, '2010')).toBeNull();
    expect(learningPathExamLevel('ja', 4)).toBe('4');
  });

  it('defines the seven HSK 2025 rows and six HSK 2010 rows', () => {
    const hsk2025 = LEARNING_PATH_EXAMS.filter(
      (exam) => exam.l2 === 'zh' && exam.scale === 'hsk_2025',
    );
    const hsk2010 = LEARNING_PATH_EXAMS.filter(
      (exam) => exam.l2 === 'zh' && exam.scale === 'hsk_2010',
    );
    expect(hsk2025.map((exam) => exam.level)).toEqual(['1', '2', '3', '4', '5', '6', '7-9']);
    expect(hsk2010.map((exam) => exam.level)).toEqual(['1', '2', '3', '4', '5', '6']);
  });

  it('returns the HSK name key with the syllabus year', () => {
    const exam = learningPathExamForStop('zh', 3, '2025');
    expect(exam).toMatchObject({
      level: '3',
      titleKey: 'exam.hsk_level',
      titleValues: { level: '3', year: 2025 },
    });
    expect(learningPathExamForStop('zh', 7, '2010')).toBeNull();
    expect(learningPathExamForStop('zh', 7, '2025')?.titleValues).toEqual({
      level: '7-9',
      year: 2025,
    });
  });

  it('covers Japanese JLPT and English Cambridge stops', () => {
    expect(learningPathExamForStop('ja', 2)).toMatchObject({
      titleKey: 'exam.jlpt',
      titleValues: { level: 'N5' },
    });
    expect(learningPathExamForStop('ja', 1)).toBeNull();
    expect(learningPathExamForStop('en', 5)).toMatchObject({
      titleKey: 'exam.cambridge',
      titleValues: { name: 'B2 First Exam' },
    });
    expect(learningPathExamForStop('fr', 3)).toBeNull();
    expect(learningPathExamForStop('zh-Hant', 3, '2010')).toMatchObject({
      level: '3',
      titleKey: 'exam.hsk_level',
    });
  });
});
