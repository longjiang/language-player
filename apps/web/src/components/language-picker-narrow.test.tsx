// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { LanguagePickerNarrow } from './language-picker-narrow';
import { LanguagePickerWide } from './language-picker-wide';

vi.mock('next-intl', () => ({ useLocale: () => 'zh-Hans' }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));

const picker = {
  selectedL1: 'en', selectedL2: 'fr', searchL1: '', searchL2: '',
  activeTab: 'l2' as const, useTraditional: false, isReady: true,
  filteredL1: [{ title: '', data: ['en', 'fr'] }],
  filteredL2: [{ title: 'Popular', data: ['fr', 'zh', 'ja', 'es'] }],
  setSelectedL1: vi.fn(), setSelectedL2: vi.fn(), setSearchL1: vi.fn(), setSearchL2: vi.fn(),
  setActiveTab: vi.fn(), setUseTraditional: vi.fn(), handleConfirm: vi.fn(), onConfirm: vi.fn(),
  getName: (code: string) => ({ fr: 'French', zh: 'Chinese', ja: 'Japanese', es: 'Spanish', en: 'English' })[code] ?? code,
  storedLevels: { fr: 3, zh: 2, ja: 6 },
};

describe('language picker switcher levels', () => {
  afterEach(cleanup);
  it('marks the active step and script independently of keyboard focus', () => {
    const { rerender } = render(<LanguagePickerNarrow {...picker} activeTab="l1" />);
    const speak = screen.getByRole('button', { name: 'title.i_speak', pressed: true });
    expect(speak.className).toContain('border-highlight-foreground');
    expect(speak.className).toContain('focus-visible:outline');
    rerender(<LanguagePickerNarrow {...picker} selectedL2="zh" activeTab="l2" useTraditional />);
    expect(speak.getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: 'title.i_learning', pressed: true }).className).toContain('border-highlight-foreground');
    expect(screen.getByRole('button', { name: 'setting.traditional', pressed: true })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'setting.simplified', pressed: false })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'action.start_learning_lang' }).className).toContain('dark:text-background');
  });

  it('shows compact levels alongside code for selected and unselected L2 only', () => {
    render(<LanguagePickerNarrow {...picker} />);
    for (const [name, level, code] of [['French', 'A2', 'FR'], ['Chinese', 'HSK 2', 'ZH'], ['Japanese', 'N1', 'JA']] as const) {
      const row = screen.getByRole('button', { name: new RegExp(name) });
      const badge = screen.getByText(level);
      expect(row.contains(badge)).toBe(true);
      expect(row.textContent?.indexOf(level)).toBeLessThan(row.textContent!.lastIndexOf(code));
    }
    expect(screen.getByRole('button', { name: /Spanish/ }).querySelector('[aria-label^="label.level"]')).toBeNull();
  });
  it('does not add badges to L1 or onboarding lists', () => {
    const { rerender } = render(<LanguagePickerNarrow {...picker} activeTab="l1" />);
    expect(screen.queryByText('A2')).toBeNull();
    rerender(<LanguagePickerNarrow {...picker} storedLevels={undefined} />);
    expect(screen.queryByText('A2')).toBeNull();
    expect(screen.queryByText('N1')).toBeNull();
  });
  it('keeps selected rows highlighted without a check and uses an unboxed full-width switcher action', () => {
    const { rerender } = render(<LanguagePickerNarrow {...picker} isSwitcher />);
    const selected = screen.getByRole('button', { name: /French/ });
    expect(selected.getAttribute('aria-pressed')).toBe('true');
    expect(selected.classList.contains('bg-accent')).toBe(true);
    expect(selected.querySelector('.lucide-check')).toBeNull();
    expect(selected.textContent).toContain('FR');
    const action = screen.getByRole('button', { name: 'action.start_learning_lang' });
    expect(action.classList.contains('w-full')).toBe(true);
    expect(action.classList.contains('min-h-12')).toBe(true);
    expect(action.parentElement?.parentElement?.classList.contains('border')).toBe(false);
    rerender(<LanguagePickerNarrow {...picker} isSwitcher activeTab="l1" />);
    const selectedL1 = screen.getByRole('button', { name: /English/ });
    expect(selectedL1.getAttribute('aria-pressed')).toBe('true');
    expect(selectedL1.querySelector('.lucide-check')).toBeNull();
    expect(selectedL1.textContent).toContain('EN');
    expect(screen.getByRole('button', { name: 'action.next' }).classList.contains('w-full')).toBe(true);
  });
  it('shows an accessible outline flask, without the old badge chrome, only for experimental L2', () => {
    const filteredL2 = [{ title: 'All', data: ['af', 'fr'] }];
    const { rerender } = render(<LanguagePickerNarrow {...picker} filteredL2={filteredL2} isSwitcher />);
    const experimental = screen.getByRole('img', { name: 'label.experimental' });
    expect(experimental.getAttribute('title')).toBe('label.experimental');
    expect(experimental.querySelector('.lucide-flask-conical')).not.toBeNull();
    expect(experimental.className).toContain('text-muted-foreground');
    expect(experimental.className).not.toMatch(/border|bg-/);
    expect(screen.getByRole('button', { name: /French/ }).querySelector('.lucide-flask-conical')).toBeNull();
    rerender(<LanguagePickerNarrow {...picker} activeTab="l1" filteredL1={filteredL2} isSwitcher />);
    expect(screen.queryByRole('img', { name: 'label.experimental' })).toBeNull();
  });
});

describe('fixed physical language row ordering', () => {
  afterEach(cleanup);
  const rtlPicker = { ...picker, filteredL1: [{ title: '', data: ['en', 'ar'] }],
    filteredL2: [{ title: 'Popular', data: ['fr', 'es'] }],
    getNameL1: (code: string) => code === 'ar' ? 'العربية' : 'English',
    getName: (code: string) => code === 'fr' ? 'الفرنسية' : 'الإسبانية', l2Rtl: true };
  function assertRow(name: string, code: string) {
    const row = screen.getByRole('button', { name: new RegExp(name) });
    const nameSpan = screen.getByText(name);
    expect(row.getAttribute('dir')).toBe('ltr');
    expect(nameSpan.getAttribute('dir')).toBe('rtl');
    expect(nameSpan.classList.contains('text-left')).toBe(true);
    expect(row.lastElementChild?.textContent).toBe(code);
  }
  it('keeps an Arabic native self-name on the left and AR on the right in the narrow switcher', () => {
    render(<LanguagePickerNarrow {...rtlPicker} activeTab="l1" isSwitcher />);
    assertRow('العربية', 'AR');
  });
  it('keeps translated RTL names and L2 level badges in fixed narrow row order', () => {
    render(<LanguagePickerNarrow {...rtlPicker} activeTab="l2" isSwitcher />);
    assertRow('الفرنسية', 'FR');
    const row = screen.getByRole('button', { name: /الفرنسية/ });
    expect(row.textContent!.indexOf('A2')).toBeLessThan(row.textContent!.lastIndexOf('FR'));
  });
  it('also preserves physical code placement in both wide picker columns', () => {
    render(<LanguagePickerWide {...rtlPicker} />);
    assertRow('العربية', 'AR');
    assertRow('الإسبانية', 'ES');
  });
});

describe('language picker embedded search', () => {
  afterEach(cleanup);
  it('uses one search field with embedded clear control and dismisses focus on selection', () => {
    const setSearchL2 = vi.fn();
    const setSelectedL2 = vi.fn();
    render(<LanguagePickerNarrow {...picker} isSwitcher searchL2="French" setSearchL2={setSearchL2} setSelectedL2={setSelectedL2} />);
    const input = screen.getByRole('textbox', { name: 'placeholder.search_languages' });
    const clear = screen.getByRole('button', { name: 'action.clear' });
    expect(input.parentElement?.contains(clear)).toBe(true);
    expect(input.parentElement?.querySelector('.lucide-search')).not.toBeNull();
    fireEvent.click(clear);
    expect(setSearchL2).toHaveBeenCalledWith('');
    input.focus();
    fireEvent.click(screen.getByRole('button', { name: /French/ }));
    expect(setSelectedL2).toHaveBeenCalledWith('fr');
    expect(document.activeElement).not.toBe(input);
    expect(screen.getByRole('button', { name: 'action.start_learning_lang' })).toBeTruthy();
  });
  it('also uses the shared field and localized clear action in both wide panels', () => {
    const setSearchL2 = vi.fn();
    render(<LanguagePickerWide {...picker} getNameL1={picker.getName} searchL2="French" setSearchL2={setSearchL2} />);
    const input = screen.getByRole('textbox', { name: 'placeholder.search_languages' });
    const clear = screen.getByRole('button', { name: 'action.clear' });
    expect(input.parentElement?.contains(clear)).toBe(true);
    fireEvent.click(clear);
    expect(setSearchL2).toHaveBeenCalledWith('');
  });
});
