// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StoredLevelTestResult } from '@langplayer/shared';
import { saveLevelTestResult } from '@/lib/level-test';
import { LevelTestView } from './level-test-view';

const mocks = vi.hoisted(() => ({
  phase: 'idle',
  l2: 'fr',
  hasSavedRun: false,
  result: null as StoredLevelTestResult | null,
  push: vi.fn(),
  start: vi.fn(), resume: vi.fn(), answer: vi.fn(), setLevel: vi.fn(), quit: vi.fn(),
}));
vi.mock('next-auth/react', () => ({ useSession: () => ({ status: 'unauthenticated', data: null }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mocks.push, replace: vi.fn() }) }));
vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({ l1: { code: 'en', name: 'English' }, l2: { code: mocks.l2, name: mocks.l2 === 'zh' ? 'Chinese' : 'French' } }),
}));
vi.mock('@/hooks/use-progress', () => ({ useProgress: () => ({ level: 4, setLevel: mocks.setLevel }) }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/hooks/use-level-test', () => ({
  useLevelTest: () => ({
    phase: mocks.phase, start: mocks.start, resume: mocks.resume, answer: mocks.answer,
    quit: mocks.quit, hasSavedRun: mocks.hasSavedRun, total: 24, answered: 1, result: mocks.result,
    item: { id: 'active', head: 'active', choices: [{ id: 'a', text: 'Active answer' }] },
  }),
}));

function stored(l2: string, level: number, completedAt: string, head: string): StoredLevelTestResult {
  return {
    engine: 'level-test-2pl-v1', l2, scale: 'cefr', theta: 0, se: 0.2,
    level, levelLow: level, levelHigh: level, bands: [],
    responses: [{ head, band: level, correct: false, chosen: 'Wrong', answer: 'Right' }],
    answered: 24, startedAt: completedAt, completedAt, durationMs: 120000,
    ladder: [],
  };
}

describe('Level test history', () => {
  beforeEach(() => {
    localStorage.clear();
    mocks.phase = 'idle';
    mocks.l2 = 'fr';
    mocks.hasSavedRun = false;
    mocks.result = null;
    vi.clearAllMocks();
  });
  afterEach(cleanup);

  it.each(['idle', 'running', 'loading', 'paused', 'error', 'finished'])('keeps the responsive page inset on the %s phase', (phase) => {
    mocks.phase = phase;
    if (phase === 'finished') mocks.result = stored('fr', 4, '2026-12-22T10:00:00Z', 'mot');
    const { container } = render(<LevelTestView />);
    const wrapper = container.firstElementChild!;
    expect(wrapper.classList.contains('px-4')).toBe(true);
    expect(wrapper.classList.contains('sm:px-6')).toBe(true);
    expect(wrapper.classList.contains('min-w-0')).toBe(true);
    const inner = wrapper.firstElementChild!;
    expect(inner.classList.contains('mx-auto')).toBe(true);
    expect(inner.classList.contains(phase === 'finished' ? 'max-w-2xl' : 'max-w-xl')).toBe(true);
  });

  it('keeps the same inset for the past-score list and read-only detail', async () => {
    saveLevelTestResult('fr', stored('fr', 4, '2026-12-22T10:00:00Z', 'mot'));
    const { container } = render(<LevelTestView />);
    const inset = container.firstElementChild!;
    fireEvent.click(screen.getByRole('button', { name: 'level_test.past_scores' }));
    expect(container.firstElementChild).toBe(inset);
    expect(inset.classList.contains('px-4')).toBe(true);
    expect(inset.firstElementChild?.classList.contains('max-w-2xl')).toBe(true);
    await waitFor(() => expect(screen.getByRole('listitem')).toBeTruthy());
    fireEvent.click(screen.getByRole('listitem').querySelector('button')!);
    expect(container.firstElementChild).toBe(inset);
    expect(screen.getByRole('button', { name: 'level_test.show_answers' })).toBeTruthy();
  });

  it('shows empty history before the first test and returns to the intro', () => {
    render(<LevelTestView />);
    fireEvent.click(screen.getByRole('button', { name: 'level_test.past_scores' }));
    expect(screen.getByText('msg.no_results')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'action.back' }));
    expect(screen.getByRole('button', { name: 'level_test.start' })).toBeTruthy();
  });

  it('opens the original stored result, exposes saved answers, and does not disturb a resumable test', () => {
    mocks.hasSavedRun = true;
    saveLevelTestResult('fr', stored('fr', 3, '2026-12-20T10:00:00Z', 'ancien'));
    saveLevelTestResult('fr', stored('fr', 5, '2026-12-21T10:00:00Z', 'nouveau'));
    saveLevelTestResult('es', stored('es', 4, '2026-12-22T10:00:00Z', 'otro'));
    render(<LevelTestView />);
    fireEvent.click(screen.getByRole('button', { name: 'level_test.past_scores' }));
    const resultRows = screen.getAllByRole('listitem');
    expect(resultRows).toHaveLength(2);
    fireEvent.click(resultRows[0]!.querySelector('button')!);
    fireEvent.click(screen.getByRole('button', { name: 'level_test.show_answers' }));
    expect(screen.getByText('nouveau')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'level_test.apply' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'level_test.retake' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'action.back' }));
    fireEvent.click(screen.getAllByRole('listitem')[1]!.querySelector('button')!);
    fireEvent.click(screen.getByRole('button', { name: 'level_test.show_answers' }));
    expect(screen.getByText('ancien')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'action.back' }));
    fireEvent.click(screen.getByRole('button', { name: 'action.back' }));
    expect(screen.getByRole('button', { name: 'level_test.resume' })).toBeTruthy();
    expect(mocks.start).not.toHaveBeenCalled();
    expect(mocks.resume).not.toHaveBeenCalled();
    expect(mocks.quit).not.toHaveBeenCalled();
    expect(mocks.setLevel).not.toHaveBeenCalled();
  });
  it('groups two equal responsive main actions, then an accessible answers disclosure, then quiet history and retake links', () => {
    mocks.phase = 'finished';
    mocks.result = stored('fr', 5, '2026-12-22T10:00:00Z', 'nouveau');
    saveLevelTestResult('fr', mocks.result);
    render(<LevelTestView />);
    const apply = screen.getByRole('button', { name: 'level_test.apply' });
    const words = screen.getByRole('button', { name: 'level_test.see_words' });
    const answers = screen.getByRole('button', { name: 'level_test.show_answers' });
    const history = screen.getByRole('button', { name: 'level_test.past_scores' });
    const retake = screen.getByRole('button', { name: 'level_test.retake' });
    const buttons = screen.getAllByRole('button');
    expect(buttons).toEqual([words, apply, answers, history, retake]);
    expect(apply.classList.contains('w-full')).toBe(true);
    expect(words.classList.contains('w-full')).toBe(true);
    expect(words.parentElement).toBe(apply.parentElement);
    expect(words.parentElement?.classList.contains('grid-cols-1')).toBe(true);
    expect(words.parentElement?.classList.contains('sm:grid-cols-2')).toBe(true);
    expect(answers.classList.contains('w-full')).toBe(false);
    expect(answers.parentElement?.parentElement?.classList.contains('border')).toBe(false);
    expect(apply.querySelector('.lucide-check')).not.toBeNull();
    expect(words.querySelector('.lucide-book-text')).not.toBeNull();
    expect(history.classList.contains('text-muted-foreground')).toBe(true);
    expect(retake.classList.contains('text-muted-foreground')).toBe(true);
    expect(answers.getAttribute('aria-expanded')).toBe('false');
    expect(document.getElementById(answers.getAttribute('aria-controls')!)?.hidden).toBe(true);
    fireEvent.click(answers);
    expect(answers.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('nouveau')).toBeTruthy();
    fireEvent.click(apply);
    expect(mocks.setLevel).toHaveBeenCalledWith(5);
    fireEvent.click(words);
    expect(mocks.push).toHaveBeenCalledWith('/en/fr/word-list?');
    fireEvent.click(history);
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', {name:'action.back'}));
    fireEvent.click(screen.getByRole('button', {name:'level_test.retake'}));
    expect(mocks.start).toHaveBeenCalledOnce();
  });

  it('renders HSK 7-9 in Chinese history and the chart, while the Word List still receives the stored band value', async () => {
    mocks.l2 = 'zh';
    const result = { ...stored('zh', 7, '2026-12-22T10:00:00Z', '词'), scale: 'hsk_2025',
      ladder: [{ value: '7-9', numeric: 7 }],
      bands: [{ numeric: 7, p: 0.9, items: 3, correct: 3 }] } as StoredLevelTestResult;
    saveLevelTestResult('zh', result);
    mocks.phase = 'finished';
    mocks.result = result;
    render(<LevelTestView />);
    expect(screen.getByText('7-9')).toBeTruthy();
    expect(screen.queryByText('C2')).toBeNull();
    fireEvent.click(screen.getByRole('button', {name: 'level_test.see_words'}));
    expect(mocks.push).toHaveBeenCalledWith('/en/zh/word-list?level=7-9');
    fireEvent.click(screen.getByRole('button', {name: 'level_test.apply'}));
    expect(mocks.setLevel).toHaveBeenCalledWith(7);
    fireEvent.click(screen.getByRole('button', {name: 'level_test.past_scores'}));
    await waitFor(() => expect(screen.getByText('HSK 7-9')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', {name: /HSK 7-9/}));
    expect(screen.getByText('7-9')).toBeTruthy();
  });

  it.each(['running', 'loading', 'paused', 'error'])('hides Past scores while the test is %s', (phase) => {
    mocks.phase = phase;
    render(<LevelTestView />);
    expect(screen.queryByRole('button', {name:'level_test.past_scores'})).toBeNull();
    if (phase === 'running') expect(screen.getByRole('radio', {name:/Active answer/})).toBeTruthy();
    if (phase === 'paused' || phase === 'error') expect(screen.getByRole('button', {name:'action.retry'})).toBeTruthy();
  });

});
