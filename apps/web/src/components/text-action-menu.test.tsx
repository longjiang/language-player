// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ReaderSpeechCallbacks } from '@langplayer/utils';
import { TextActionMenu } from './text-action-menu';

const mocks = vi.hoisted(() => ({ speak: vi.fn(), stop: vi.fn(), cancel: vi.fn(), pause: vi.fn(() => true), resume: vi.fn(() => true) }));
vi.mock('next-intl', () => ({ useLocale: () => 'en' }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/providers/language-provider', () => ({ useLanguage: () => ({ l1: { code: 'en' }, l2: { code: 'es' } }) }));
vi.mock('@/providers/settings-provider', () => ({ useSettingsContext: () => ({ getL2: () => ({ display: { translation: true } }), tokenizedText: { zoom: 0, leading: 1.5, translationSize: .75 } }) }));
vi.mock('@/hooks/use-glyph-lang', () => ({ useGlyphLang: () => 'es' }));
vi.mock('@/hooks/use-speech', () => ({ useSpeech: () => ({ speak: mocks.speak, stop: mocks.stop }) }));
vi.mock('@/hooks/use-text-actions', () => ({ useTextActions: () => ({
  activeAction: null, close: vi.fn(), resetTranslate: vi.fn(), handleCopy: vi.fn(), handleTranslate: vi.fn(), textZoomFactor: 1,
}) }));
vi.mock('@/components/text-action-panels', () => ({ TranslatePanel: () => null, renderInlineMarkdown: (s: string) => s }));
vi.mock('@/components/ai-explanation', () => ({ AiExplanation: () => null }));
vi.mock('@/components/voice-picker', () => ({ VoicePicker: ({ scope, languageCode }: { scope: string; languageCode: string }) => <div>{scope} voice {languageCode}</div> }));
vi.mock('@/components/ui/popover', async () => {
  const { createContext, useContext } = await import('react');
  const C = createContext<{ open: boolean; onOpenChange: (v: boolean) => void }>({ open: false, onOpenChange: () => {} });
  return {
    Popover: ({ open, onOpenChange, children }: import('react').PropsWithChildren<{ open: boolean; onOpenChange: (v: boolean) => void }>) => <C.Provider value={{ open, onOpenChange }}>{children}</C.Provider>,
    PopoverTrigger: ({ children, ...props }: import('react').ComponentProps<'button'>) => { const ctx = useContext(C); return <button {...props} onClick={() => ctx.onOpenChange(!ctx.open)}>{children}</button>; },
    PopoverContent: ({ children }: import('react').PropsWithChildren) => useContext(C).open ? <div>{children}</div> : null,
  };
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.speak.mockReturnValue({ cancel: mocks.cancel, pause: mocks.pause, resume: mocks.resume });
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function openSpeak(index = 0) {
  fireEvent.click(screen.getAllByRole('button', { name: 'action.more' })[index]!);
  fireEvent.click(screen.getByRole('button', { name: 'action.speak' }));
}
function callbacks(index = 0) { return mocks.speak.mock.calls[index]?.[3] as ReaderSpeechCallbacks; }

it('opens the shared bar for a standalone review/subtitle block and advances only within it', () => {
  render(<TextActionMenu text="La biblioteca abre todos los días. Hoy iremos allí." l2Code="es"><span>Sample text</span></TextActionMenu>);
  openSpeak();
  expect(mocks.speak.mock.calls[0]?.[0]).toBe('La biblioteca abre todos los días.');
  expect(callbacks().nextTexts).toEqual(['Hoy iremos allí.']);
  const bar = screen.getByRole('group', { name: 'action.speak' });
  act(() => callbacks().onLoading?.(true));
  expect(within(bar).getByRole('button', { name: 'action.pause' }).getAttribute('aria-busy')).toBe('true');
  vi.useFakeTimers();
  act(() => callbacks().onDone());
  act(() => vi.advanceTimersByTime(500));
  vi.useRealTimers();
  expect(mocks.speak.mock.calls[1]?.[0]).toBe('Hoy iremos allí.');
  act(() => callbacks(1).onDone());
  expect(screen.queryByRole('group', { name: 'action.speak' })).toBeNull();
});

it('only one standalone action bar exists and the speaking head opens reader controls', () => {
  render(<><TextActionMenu text="La biblioteca abre todos los días." l2Code="es"><span>One</span></TextActionMenu>
    <TextActionMenu text="La ciudad tiene muchos jardines." l2Code="es"><span>Two</span></TextActionMenu></>);
  openSpeak(0);
  openSpeak(1);
  expect(mocks.speak).toHaveBeenCalledTimes(2);
  expect(screen.getAllByRole('group', { name: 'action.speak' })).toHaveLength(1);
  expect(mocks.cancel).toHaveBeenCalled();
  fireEvent.click(within(screen.getByRole('group', { name: 'action.speak' })).getByRole('button', { name: 'setting.speech' }));
  expect(screen.getByText('reader voice es')).toBeTruthy();
  expect(mocks.pause).toHaveBeenCalled();
});

it('stops when the underlying review card changes rather than automatically reading a new card', () => {
  const view = render(<TextActionMenu text="La biblioteca abre todos los días." l2Code="es"><span>One</span></TextActionMenu>);
  openSpeak();
  view.rerender(<TextActionMenu text="La ciudad tiene muchos jardines." l2Code="es"><span>Two</span></TextActionMenu>);
  expect(mocks.speak).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('group', { name: 'action.speak' })).toBeNull();
});

it('keeps reader column geometry and split handle unchanged before, during and after translation', () => {
  const props = {
    text: 'La biblioteca abre todos los días.', l2Code: 'es',
    sideBySideBreakpoint: 'md' as const, translationSplit: 0.55,
    onTranslationSplitChange: vi.fn(), reserveTranslationColumn: true,
  };
  const view = render(<TextActionMenu {...props}><span>Source</span></TextActionMenu>);
  const sourceColumn = screen.getByText('Source').parentElement!;
  const layout = sourceColumn.parentElement!;
  const translation = layout.querySelector<HTMLElement>('[data-reader-translation-column]')!;
  const divider = layout.querySelector('[data-reader-translation-divider]')!;
  expect(divider).toBeTruthy();
  expect(layout.className).toContain('md:items-start');
  expect(sourceColumn.style.flexGrow).toBe('0.55');
  expect(Number(translation.style.flexGrow)).toBeCloseTo(0.45);
  expect(translation.textContent).toBe('');
  const geometry = [layout.className, sourceColumn.style.cssText, translation.style.flexGrow, translation.style.flexBasis, divider.className];
  view.rerender(<TextActionMenu {...props} loading><span>Source</span></TextActionMenu>);
  expect(layout.querySelector('.animate-pulse')).toBeTruthy();
  expect([layout.className, sourceColumn.style.cssText, translation.style.flexGrow, translation.style.flexBasis, divider.className]).toEqual(geometry);
  view.rerender(<TextActionMenu {...props} translationAligned={{ text: 'The library opens every day.', map: null, active: null }}><span>Source</span></TextActionMenu>);
  expect(screen.getByText('The library opens every day.')).toBeTruthy();
  expect(layout.querySelector('[data-reader-translation-column]')).toBe(translation);
  expect([layout.className, sourceColumn.style.cssText, translation.style.flexGrow, translation.style.flexBasis, divider.className]).toEqual(geometry);
});

it('sets RTL direction on the actual source block while LTR translation stays independent',()=>{
  render(<TextActionMenu text="وصل القطار إلى المحطة" l2Code="ar" l1Code="de" translation="Der Zug ist am Bahnhof angekommen." translationBelow>
    <span dir="rtl">Arabic source fixture</span>
  </TextActionMenu>);
  const source=screen.getByText('Arabic source fixture').parentElement!;
  const translation=screen.getByText('Der Zug ist am Bahnhof angekommen.');
  expect(source.tagName).toBe('DIV');
  expect(source.getAttribute('dir')).toBe('rtl');
  expect(source.parentElement!.parentElement!.getAttribute('dir')).toBe('rtl');
  expect(source.classList.contains('text-start')).toBe(true);
  const tr=translation.closest('[dir]')!;
  expect(tr.getAttribute('dir')).toBe('ltr');
  expect(tr.classList.contains('text-start')).toBe(true);
});
