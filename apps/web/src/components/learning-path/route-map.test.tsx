// @vitest-environment jsdom
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { learningPathStops } from '@langplayer/shared';

vi.mock('@/hooks/use-t', () => ({
  useT: () => (key: string, values?: Record<string, unknown>) => {
    if (key === 'study_time.minutes') return `${values?.minutes}m`;
    if (key === 'study_time.time_logged') return `Time logged: ${values?.time}`;
    if (key === 'level.name') return `Level ${values?.level}`;
    if (key === 'path.level_title') return `${values?.category} — ${values?.level}`;
    if (key === 'path.hours_range') return `${values?.low}–${values?.high} hours`;
    if (key === 'path.hours_approx') return `≈${values?.num} hours`;
    if (key === 'path.pass_exam') return `Pass the ${values?.exam} exam`;
    if (key === 'exam.hsk_level') return `HSK ${values?.level} (${values?.year})`;
    if (key === 'exam.jlpt') return `JLPT ${values?.level}`;
    if (key === 'exam.cambridge') return `Cambridge ${values?.name}`;
    return key;
  },
}));

import { LearningPathRouteMap } from './route-map';

describe('learning path route map', () => {
  it('marks exactly one stop as the current one', () => {
    const { container } = render(
      <LearningPathRouteMap
        l2="zh"
        scale="2025"
        stops={learningPathStops('zh', '2025')}
        level={4}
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
      />,
    );
    expect(container.querySelectorAll('.learning-path-pulse')).toHaveLength(1);
    expect(
      screen.getByText('Pass the HSK 4 (2025) exam').closest('a')?.getAttribute('href'),
    ).toBe('http://www.chinesetest.cn/gosign.do?id=1&lid=0#');
    expect(screen.getByText('Pass the HSK 7-9 (2025) exam')).not.toBeNull();
  });

  it('draws a rail for every stop, including the final C2 block', () => {
    const { container } = render(
      <LearningPathRouteMap
        l2="zh"
        scale="2010"
        stops={learningPathStops('zh', '2010')}
        level={7}
      />,
    );
    const rails = container.querySelectorAll('[data-rail]');
    expect(rails).toHaveLength(7);
    // The last rail carries the C2 stop's emerald colour.
    expect((rails[6] as HTMLElement).style.backgroundColor).toBe('rgb(16, 185, 129)');
    // HSK 2010 has no level-7 exam, so the C2 stop has no milestone.
    expect(screen.queryByText(/Pass the .*7-9/)).toBeNull();
  });

  it('shows no marker when no level is set', () => {
    render(
      <LearningPathRouteMap
        l2="zh"
        scale="2025"
        stops={learningPathStops('zh', '2025')}
        level={undefined}
      />,
    );
    expect(screen.queryByText('path.you_are_here')).toBeNull();
  });
  it('shows positive saved level time only on the matching stop below investment', () => {
    const {container}=render(<LearningPathRouteMap l2="zh" scale="2025" stops={learningPathStops('zh','2025')} level={5}
      logged={{'3':120000,'4':0,unknown:300000}} />);
    expect(screen.getAllByText(/Time logged:/)).toHaveLength(1);
    const stop=container.querySelector('[data-level="3"]');
    expect(stop?.textContent).toContain('Time logged: 2m');
    expect(stop?.querySelector('p + p')?.textContent).toBe('Time logged: 2m');
    expect(container.querySelector('[data-level="5"] [aria-current="step"]')).not.toBeNull();
  });
});
