// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LanguageLevelSelect } from './language-level-select';
import { DashboardLevelBadge } from './dashboard/level-badge';

vi.mock('@/hooks/use-t', () => ({ useT: () => () => 'Advanced II' }));
afterEach(cleanup);

describe('language proficiency display', () => {
  it.each(['zh', 'zh-Hant', 'lzh'])('shows HSK 7-9 on the level picker and dashboard for %s', (l2Code) => {
    render(<><LanguageLevelSelect l2Code={l2Code} value={7} onChange={() => {}} /><DashboardLevelBadge level={7} l2Code={l2Code} /></>);
    expect(screen.getByRole('combobox').textContent).toContain('HSK 7-9');
    expect(screen.getByTitle('HSK 7-9')).toBeTruthy();
    expect(screen.queryByTitle('CEFR C2')).toBeNull();
  });
  it.each(['fr', 'ja'])('retains CEFR C2 for %s', (l2Code) => {
    render(<><LanguageLevelSelect l2Code={l2Code} value={7} onChange={() => {}} /><DashboardLevelBadge level={7} l2Code={l2Code} /></>);
    expect(screen.getByRole('combobox').textContent).toContain('CEFR C2');
    expect(screen.getByTitle('CEFR C2')).toBeTruthy();
  });
});
