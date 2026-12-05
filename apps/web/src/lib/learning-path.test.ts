import { describe, expect, it } from 'vitest';
import {
  examForStop,
  examsRequestUrl,
  parseExams,
  scaleFromSearchParams,
  type LearningPathExam,
} from './learning-path';

describe('learning path web data', () => {
  it('reads the scale from the query string, defaulting to 2025', () => {
    expect(scaleFromSearchParams(new URLSearchParams('scale=2010'))).toBe('2010');
    expect(scaleFromSearchParams(new URLSearchParams('scale=2025'))).toBe('2025');
    expect(scaleFromSearchParams(new URLSearchParams('scale=nonsense'))).toBe('2025');
    expect(scaleFromSearchParams(new URLSearchParams())).toBe('2025');
  });

  it('filters the exams request by syllabus for Chinese only', () => {
    const zh = new URL(examsRequestUrl('zh', '2010'));
    expect(zh.pathname).toBe('/content/exams');
    expect(zh.searchParams.get('filter[l2][eq]')).toBe('zh');
    expect(zh.searchParams.get('filter[scale][eq]')).toBe('hsk_2010');

    const zhHans = new URL(examsRequestUrl('zh-Hans', '2025'));
    expect(zhHans.searchParams.get('filter[l2][eq]')).toBe('zh');
    expect(zhHans.searchParams.get('filter[scale][eq]')).toBe('hsk_2025');

    const ja = new URL(examsRequestUrl('ja', '2010'));
    expect(ja.searchParams.get('filter[l2][eq]')).toBe('ja');
    expect(ja.searchParams.get('filter[scale][eq]')).toBeNull();
  });

  it('keeps only well-formed exam rows', () => {
    const rows = parseExams({
      data: [
        { level: '1', title: 'HSK 1 (2025)', url: 'https://example.com/hsk1' },
        { level: 2, title: 'bad level', url: 'https://example.com/2' },
        { level: '3', title: 'no url' },
        { level: '4', title: 'bad url', url: 'javascript:alert(1)' },
        null,
      ],
    });
    expect(rows).toEqual([
      { level: '1', title: 'HSK 1 (2025)', url: 'https://example.com/hsk1' },
    ]);
    expect(parseExams({ data: 'nope' })).toEqual([]);
    expect(parseExams(null)).toEqual([]);
  });

  it('maps a stop to its exam row, with no 2010 level-7 exam', () => {
    const exams: LearningPathExam[] = [
      { level: '3', title: 'HSK 3 (2025)', url: 'https://example.com/3' },
      { level: '7-9', title: 'HSK 7-9 (2025)', url: 'https://example.com/79' },
    ];
    expect(examForStop(exams, 'zh', 3, '2025')?.title).toBe('HSK 3 (2025)');
    expect(examForStop(exams, 'zh', 7, '2025')?.title).toBe('HSK 7-9 (2025)');
    expect(examForStop(exams, 'zh', 7, '2010')).toBeNull();
    expect(examForStop(exams, 'zh', 4, '2025')).toBeNull();
  });
});
