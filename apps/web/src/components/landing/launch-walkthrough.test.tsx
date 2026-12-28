// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { LaunchWalkthrough } from './launch-walkthrough';

vi.mock('next-intl', () => ({ useLocale: () => 'en' }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} });
afterEach(cleanup);

it('renders the selected panel immediately after its accordion trigger and keeps the real feature chapters', () => {
  const onJump = vi.fn();
  render(<LaunchWalkthrough onJump={onJump} />);
  expect(screen.getAllByRole('button', { expanded: false })).toHaveLength(5);
  const difficulty=screen.getByRole('button',{name:'feature.smart_difficulty'});
  fireEvent.click(difficulty);
  const panel=screen.getByRole('region',{name:'feature.smart_difficulty'});
  expect(difficulty.parentElement?.nextElementSibling).toBe(panel);
  const start=within(panel).getAllByRole('link').map(el=>el.getAttribute('href'));
  // The actual level-pill control filters the bundled catalog data.
  const level=within(panel).getByRole('button',{name:'HSK 3'});
  fireEvent.click(level);
  expect(within(panel).getAllByRole('link').map(el=>el.getAttribute('href'))).not.toEqual(start);
  fireEvent.click(within(panel).getByRole('button',{name:'landing.watch_intro'}));
  expect(onJump).toHaveBeenLastCalledWith('difficulty');
});

it('uses local dictionary lookup, toggles subtitles, and shows a no-network illustrative explanation', () => {
  render(<LaunchWalkthrough onJump={vi.fn()} />);
  const subtitles=screen.getByRole('region',{name:'feature.dual_subtitles'});
  expect(within(subtitles).getAllByText('landing.example_arrival')).toHaveLength(2);
  fireEvent.click(within(subtitles).getByRole('switch',{name:'label.show_translation'}));
  expect(within(subtitles).queryByText('landing.example_arrival')).toBeNull();
  fireEvent.click(within(subtitles).getByRole('button',{name:'终于'}));
  expect(within(subtitles).getByTestId('demo-dictionary-card')).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'pro.feature_ai'}));
  const ai=screen.getByRole('region',{name:'pro.feature_ai'});
  fireEvent.click(within(ai).getByRole('button',{name:'action.let_ai_explain'}));
  expect(within(ai).getByText('landing.example_ai_explanation')).toBeTruthy();
});

it('switches the same illustrated reader to clean text, keeping a tappable word in both layouts',()=>{
  render(<LaunchWalkthrough onJump={vi.fn()}/>);
  fireEvent.click(screen.getByRole('button',{name:'title.reading'}));
  const reading=screen.getByRole('region',{name:'title.reading'});
  expect(within(reading).getByRole('img',{name:'Un paseo por Kioto'})).toBeTruthy();
  fireEvent.click(within(reading).getByRole('button',{name:'Kioto'}));
  expect(within(reading).getByTestId('demo-dictionary-card')).toBeTruthy();
  fireEvent.click(within(reading).getByRole('button',{name:'landing.layout_clean_text'}));
  expect(within(reading).queryByRole('img',{name:'Un paseo por Kioto'})).toBeNull();
  fireEvent.click(within(reading).getAllByRole('button',{name:'Kioto'})[0]!);
  expect(within(reading).getByTestId('demo-dictionary-card')).toBeTruthy();
});

it('offers all four actual review modes and only shows ratings after an answer',()=>{
  render(<LaunchWalkthrough onJump={vi.fn()}/>);
  fireEvent.click(screen.getByRole('button',{name:'title.review'}));
  const review=screen.getByRole('region',{name:'title.review'});
  expect(within(review).queryByRole('button',{name:'review.good'})).toBeNull();
  fireEvent.click(within(review).getByRole('button',{name:'终于'}));
  expect(within(review).getByRole('button',{name:'review.good'})).toBeTruthy();
  fireEvent.click(within(review).getByRole('button',{name:'review.recall_mode'}));
  expect(within(review).queryByRole('button',{name:'review.good'})).toBeNull();
  fireEvent.click(within(review).getByRole('button',{name:'action.check_answer'}));
  expect(within(review).getByRole('button',{name:'review.good'})).toBeTruthy();
  fireEvent.click(within(review).getByRole('button',{name:'review.spell_mode'}));
  expect(within(review).getByRole('textbox',{name:'review.spell_prompt'})).toBeTruthy();
  fireEvent.click(within(review).getByRole('button',{name:'review.scrabble_mode'}));
  expect(within(review).getByText('review.scrabble_prompt')).toBeTruthy();
});
