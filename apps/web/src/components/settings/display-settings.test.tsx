// @vitest-environment jsdom
import { StrictMode } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSettingsV2 } from '@langplayer/shared';
import { DisplaySettings } from './display-settings';

const state = vi.hoisted(() => ({ current: null as ReturnType<typeof createSettingsV2> | null, updateL2: vi.fn() }));
const saved = vi.hoisted(() => vi.fn());
vi.mock('sonner', () => ({ toast: { success: saved } }));
vi.mock('@/hooks/use-translation-owner',()=>({useTranslationOwner:()=> 'fixture-owner'}));
vi.mock('@/providers/language-provider', () => ({ useLanguage: () => ({ l1: { code: 'en' }, l2: { code: 'zh' } }) }));
vi.mock('@/providers/settings-provider', () => ({ useSettingsContext: () => ({
  ...state.current,
  getL2: () => state.current!.l2.zh,
  updateL2: state.updateL2,
  updateDisplay: vi.fn(),
  updateTokenizedText: vi.fn(),
  ensureL2: vi.fn(),
  loaded: true,
  cloudHydrated: true,
}) }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/components/tokenized-text', () => ({ TokenizedText: () => null }));
vi.mock('@/components/text-action-menu', () => ({ TextActionMenu: () => null }));
vi.mock('@/components/text-action-panels', () => ({ renderInlineMarkdown: () => null }));
vi.mock('@/lib/translate', () => ({ translateText: async () => '' }));

beforeEach(() => {
  state.current = createSettingsV2('zh');
  state.current.l2.zh!.display.translation = false;
  state.updateL2.mockClear();
});
afterEach(() => {
  cleanup();
  saved.mockClear();
  vi.useRealTimers();
});

it('announces only local edits and coalesces repeated slider movements', () => {
  vi.useFakeTimers();
  render(<StrictMode><DisplaySettings /></StrictMode>);
  vi.advanceTimersByTime(1300);
  expect(saved).not.toHaveBeenCalled();
  const slider = screen.getByRole('slider', { name: 'setting.pdf_underline_offset' });
  fireEvent.change(slider, { target: { value: '10' } });
  fireEvent.change(slider, { target: { value: '11' } });
  vi.advanceTimersByTime(1300);
  expect(saved).toHaveBeenCalledOnce();
  expect(saved).toHaveBeenCalledWith('msg.settings_saved');
});

describe('PDF overlay display settings', () => {
  it('keeps the underline control when Quick Gloss is off', () => {
    state.current!.tokenizedText.quickGloss = false;
    render(<DisplaySettings />);
    expect(screen.getByRole('slider', { name: 'setting.pdf_underline_offset' })).toBeTruthy();
    expect(screen.queryByRole('slider', { name: 'setting.pdf_gloss_offset' })).toBeNull();
    expect(screen.queryByText('setting.pdf_quick_gloss')).toBeNull();
  });

  it('shows true zero offsets for new preferences', () => {
    state.current!.tokenizedText.quickGloss = true;
    render(<DisplaySettings />);
    expect(screen.getAllByText('0%')).toHaveLength(2);
  });

  it('persists mode and the signed overlay offsets per language without changing other settings', () => {
    state.current!.tokenizedText.quickGloss = true;
    state.current!.l2.zh!.display.pdfOverlay = { underline: 7, gloss: -15, mode: 'phonetic' };
    render(<DisplaySettings />);
    const gloss = screen.getByRole('slider', { name: 'setting.pdf_gloss_offset' });
    expect(gloss.getAttribute('min')).toBe('-50');
    expect(gloss.getAttribute('max')).toBe('50');
    expect(screen.getByText('+15%')).toBeTruthy();
    expect(screen.getByText('−7%')).toBeTruthy();
    expect(screen.queryByText('-50')).toBeNull();
    expect(screen.queryByText('50')).toBeNull();
    expect(screen.getAllByText('setting.pdf_offset_lower')).toHaveLength(2);
    expect(screen.getAllByText('setting.pdf_offset_higher')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'setting.pdf_gloss_definition' }));
    expect(state.updateL2).toHaveBeenLastCalledWith('zh', {
      display: { ...state.current!.l2.zh!.display, pdfOverlay: { underline: 7, gloss: -15, mode: 'definition' } },
    });
    fireEvent.change(screen.getByRole('slider', { name: 'setting.pdf_underline_offset' }), { target: { value: '25' } });
    expect(state.updateL2).toHaveBeenLastCalledWith('zh', {
      display: { ...state.current!.l2.zh!.display, pdfOverlay: { underline: -25, gloss: -15, mode: 'phonetic' } },
    });
  });
});
