// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { LaunchWalkthrough } from './launch-walkthrough';

vi.mock('next-intl', () => ({ useLocale: () => 'en' }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
afterEach(cleanup);

it('folds both new features into the six-mode demonstration and jumps to their own chapters', () => {
  const onJump = vi.fn();
  render(<LaunchWalkthrough onJump={onJump} />);
  expect(screen.getAllByRole('button', { pressed: false })).toHaveLength(5);
  fireEvent.click(screen.getByRole('button', { name: 'feature.smart_difficulty' }));
  expect(screen.getByRole('img', { name: 'feature.smart_difficulty' }).getAttribute('src')).toBe('/img/landing/difficulty-0.webp');
  fireEvent.click(screen.getByRole('button', { name: 'landing.watch_intro' }));
  expect(onJump).toHaveBeenLastCalledWith('difficulty');
  fireEvent.click(screen.getByRole('button', { name: 'pro.feature_ai' }));
  expect(screen.queryByText('landing.example_ai_explanation')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'action.let_ai_explain' }));
  expect(screen.getByText('landing.example_ai_explanation')).toBeTruthy();
  expect(screen.getAllByText('landing.interactive_example')).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'landing.watch_intro' }));
  expect(onJump).toHaveBeenLastCalledWith('ai');
  fireEvent.click(screen.getByRole('button', { name: 'title.reading' }));
  expect(screen.getByRole('img', { name: 'landing.original_layout' })).toBeTruthy();
});
