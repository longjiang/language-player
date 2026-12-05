// @vitest-environment jsdom
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { learningPathStops } from '@langplayer/shared';
import type { LearningPathExam } from '@/lib/learning-path';

vi.mock('@/hooks/use-t', () => ({
  useT: () => (key: string, values?: Record<string, unknown>) => {
    if (key === 'level.name') return `Level ${values?.level}`;
    if (key === 'path.level_title') return `${values?.category} — ${values?.level}`;
    if (key === 'path.hours_range') return `${values?.low}–${values?.high} hours`;
    if (key === 'path.hours_approx') return `≈${values?.num} hours`;
    if (key === 'path.pass_exam') return `Pass the ${values?.exam} exam`;
    return key;
  },
}));

import { LearningPathRouteMap } from './route-map';

function examsFor2025(): LearningPathExam[] {
  return [
    { level: '1', title: 'HSK 1 (2025)', url: 'https://example.com/1' },
    { level: '2', title: 'HSK 2 (2025)', url: 'https://example.com/2' },
    { level: '3', title: 'HSK 3 (2025)', url: 'https://example.com/3' },
    { level: '4', title: 'HSK 4 (2025)', url: 'https://example.com/4' },
    { level: '7-9', title: 'HSK 7-9 (2025)', url: 'https://example.com/79' },
  ];
}

describe('learning path route map', () => {
  it('marks exactly one stop as the current one', () => {
    const { container } = render(
      <LearningPathRouteMap
        l2="zh"
        scale="2025"
        stops={learningPathStops('zh', '2025')}
        level={4}
        exams={examsFor2025()}
      />,
    );
    expect(screen.getAllByText('path.you_are_here')).toHaveLength(1);
    expect(container.querySelector('[data-level="4"] [aria-current="step"]')).not.toBeNull();
    expect(container.querySelectorAll('[aria-current="step"]')).toHaveLength(1);
  });

  it('pulses only the current stop and links each milestone', () => {
    const { container } = render(
      <LearningPathRouteMap
        l2="zh"
        scale="2025"
        stops={learningPathStops('zh', '2025')}
        level={4}
        exams={examsFor2025()}
      />,
    );
    expect(container.querySelectorAll('.learning-path-pulse')).toHaveLength(1);
    expect(
      screen.getByText('Pass the HSK 4 (2025) exam').closest('a')?.getAttribute('href'),
    ).toBe('https://example.com/4');
    // Stops without an exam row (5 and 6 here) show no milestone line.
    expect(screen.queryByText('Pass the HSK 5 (2025) exam')).toBeNull();
    // HSK 2025 shows the 7-9 milestone.
    expect(screen.getByText('Pass the HSK 7-9 (2025) exam')).not.toBeNull();
  });

  it('draws no level-7 milestone under HSK 2010', () => {
    render(
      <LearningPathRouteMap
        l2="zh"
        scale="2010"
        stops={learningPathStops('zh', '2010')}
        level={undefined}
        exams={[{ level: '3', title: 'HSK 3 (2010)', url: 'https://example.com/3' }]}
      />,
    );
    expect(screen.queryByText(/Pass the .*7-9/)).toBeNull();
    // No level set: nothing is current.
    expect(screen.queryByText('path.you_are_here')).toBeNull();
  });
});
