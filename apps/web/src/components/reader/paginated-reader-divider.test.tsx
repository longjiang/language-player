// @vitest-environment jsdom
import { useContext, useState } from 'react';
import type { ReaderSpeechCallbacks } from '@langplayer/utils';
import { ReaderPlaybackBlockContext } from './reader-playback-context';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { PaginatedReader } from './paginated-reader';
import { TranslationSplitHandle } from './translation-split-handle';

const mocks = vi.hoisted(() => ({
  next: vi.fn(), prev: vi.fn(), commit: vi.fn(), chrome: vi.fn(),
  speak: vi.fn(), stop: vi.fn(), goToPage: vi.fn(),
}));
vi.mock('@/hooks/use-translation-owner',()=>({useTranslationOwner:()=> 'fixture-owner'}));
vi.mock('next-intl', () => ({ useLocale: () => 'en' }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/hooks/use-glyph-lang', () => ({ useGlyphLang: () => 'es' }));
vi.mock('@/hooks/use-speech', () => ({ useSpeech: () => ({ speak: mocks.speak, stop: mocks.stop }) }));
vi.mock('@/providers/settings-provider', () => ({
  useSettingsContext: () => ({ display: {}, tokenizedText: { zoom: 1, leading: 1.4 },
    getL2: () => ({ display: { translation: true } }), updateDisplay: vi.fn(), updateL2: vi.fn() }),
}));
vi.mock('@/components/tokenized-text', () => ({ TokenizedText: () => null }));
vi.mock('@/components/text-action-menu', () => ({ TextActionMenu: () => null }));
vi.mock('@/components/voice-picker', () => ({ VoicePicker: () => null }));
vi.mock('@/hooks/use-paginated-reader', async () => {
  const { useRef } = await import('react');
  const pageBlocks = [{ key: 'text-0', kind: 'text', text: 'Hola mundo.', block: {} }];
  const measureWindow: never[] = [];
  return { usePaginatedReader: () => ({
    viewportRef: useRef(null), measureRef: useRef(null),
    page: 2, totalPages: 3, hasPrev: true, hasNext: true, measuring: false,
    prevPage: mocks.prev, nextPage: mocks.next, goToPage: mocks.goToPage,
    pageBlocks, measureWindow, tokenCache: new Map(), blockTranslations: {}, isTranslating: false,
  }) };
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

function Row({direction = 'ltr'}: {direction?: 'ltr' | 'rtl'}) {
  const [ratio, setRatio] = useState(0.6);
  return <div><span>Reader text</span>
    <TranslationSplitHandle direction={direction} ratio={ratio} onChange={setRatio} onCommit={mocks.commit} />
    <span data-testid="ratio">{ratio}</span>
  </div>;
}
function setup(direction: 'ltr' | 'rtl' = 'ltr') {
  render(<PaginatedReader blocks={[]} onLemmatize={async () => []}
    onPageTranslate={async () => ({})} l1={{ code: 'en' }} l2={{ code: 'es' }} ctx={{}}
    immersive onToggleChrome={mocks.chrome}
    renderBlock={() => <Row direction={direction} />} renderMeasureBlock={() => null} />);
  const divider = screen.getByRole('separator', { name: 'reader.original_column_width' });
  const row = divider.parentElement!;
  const content = row.parentElement!;
  const viewport = content.parentElement!;
  divider.setPointerCapture = vi.fn();
  divider.hasPointerCapture = vi.fn(() => true);
  divider.releasePointerCapture = vi.fn();
  viewport.setPointerCapture = vi.fn();
  Object.defineProperty(viewport, 'clientWidth', { value: 1000 });
  row.getBoundingClientRect = () => ({ left: 0, width: 1000 } as DOMRect);
  return { divider, content, viewport };
}
function pointer(target: Element, type: string, x: number, pointerId = 1) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, { pointerType: 'touch', pointerId, clientX: x, clientY: 30, button: 0 });
  fireEvent(target, event);
}

it('resizes with a touch drag without moving the page or toggling the chrome', () => {
  const { divider, content, viewport } = setup();
  pointer(divider.firstElementChild!, 'pointerdown', 600);
  pointer(divider, 'pointermove', 400);
  expect(Number(screen.getByTestId('ratio').textContent)).toBeCloseTo(0.4);
  expect(content.style.transform).toBe('');
  pointer(divider, 'pointerup', 400);
  fireEvent.click(divider);
  act(() => vi.runAllTimers());
  expect(divider.setPointerCapture).toHaveBeenCalledWith(1);
  expect(mocks.commit).toHaveBeenCalledWith(expect.closeTo(0.4));
  expect(viewport.setPointerCapture).not.toHaveBeenCalled();
  expect(mocks.prev).not.toHaveBeenCalled();
  expect(mocks.next).not.toHaveBeenCalled();
  expect(mocks.chrome).not.toHaveBeenCalled();
});

it('still pages on a body swipe, and ignores a cancel from another pointer', () => {
  const { divider, content, viewport } = setup();
  const text = screen.getByText('Reader text');
  pointer(text, 'pointerdown', 600);
  pointer(text, 'pointermove', 480);
  expect(content.style.transform).toBe('translateX(-120px)');
  pointer(divider, 'pointercancel', 300, 2);
  expect(content.style.transform).toBe('translateX(-120px)');
  pointer(text, 'pointerup', 480);
  act(() => vi.runAllTimers());
  expect(viewport.setPointerCapture).toHaveBeenCalledWith(1);
  expect(mocks.next).toHaveBeenCalledTimes(1);
  expect(mocks.prev).not.toHaveBeenCalled();
});


function StartSpeech() {
  const block = useContext(ReaderPlaybackBlockContext);
  return <><button onClick={() => block?.start()}>Start test speech</button><span data-testid="speech-range">{block?.range ? `${block.range.start}:${block.range.end}` : 'none'}</span></>;
}

it('shows a busy ring around the still-clickable Pause button and clears it on pause', () => {
  const pause = vi.fn(() => true);
  const session = { pause, resume: vi.fn(() => true), cancel: vi.fn() };
  mocks.speak.mockImplementation((_text: string, _code: string, _rate?: number, callbacks?: ReaderSpeechCallbacks) => {
    callbacks?.onLoading?.(true);
    return session;
  });
  render(<PaginatedReader blocks={[]} onLemmatize={async () => []}
    onPageTranslate={async () => ({})} l1={{ code: 'en' }} l2={{ code: 'es' }} ctx={{}}
    immersive renderBlock={() => <StartSpeech />} renderMeasureBlock={() => null} />);
  fireEvent.click(screen.getByRole('button', { name: 'Start test speech' }));
  const control = screen.getByRole('button', { name: 'action.pause' });
  expect(control.getAttribute('aria-busy')).toBe('true');
  expect(control.querySelector('.border-t-primary')).not.toBeNull();
  expect(screen.getByTestId('speech-range').textContent).toBe('0:11');
  fireEvent.click(control);
  expect(pause).toHaveBeenCalledOnce();
  const play = screen.getByRole('button', { name: 'action.play' });
  expect(play.getAttribute('aria-busy')).toBe('false');
  expect(play.querySelector('.border-t-primary')).toBeNull();
  expect(screen.getByTestId('speech-range').textContent).toBe('0:11');
  fireEvent.click(screen.getByRole('button',{name:'action.close'}));
  expect(screen.getByTestId('speech-range').textContent).toBe('none');
});

it('centers the active line above the speech overlay and never follows layout-only reflow', () => {
  const observers: Array<() => void> = [];
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { observers.push(callback); }
    observe() {}
    disconnect() {}
  });
  mocks.speak.mockImplementation(() => ({ pause: () => true, resume: () => true, cancel: vi.fn() }));
  function ActiveText() {
    const block = useContext(ReaderPlaybackBlockContext);
    return <div data-reader-speech-active={block?.active || undefined}>
      <button onClick={() => block?.start()}>Start follow test</button>
      <span data-testid="follow-mark" data-reader-speech-range={block?.active || undefined}>Hola mundo.</span>
    </div>;
  }
  const { container } = render(<PaginatedReader blocks={[]} onLemmatize={async () => []}
    onPageTranslate={async () => ({})} l1={{ code: 'en' }} l2={{ code: 'es' }} ctx={{}}
    immersive chromeVisible={false} renderBlock={() => <ActiveText />} renderMeasureBlock={() => null} />);
  const mark = screen.getByTestId('follow-mark');
  const viewport = mark.parentElement!.parentElement!.parentElement!;
  const rect = (top: number, height: number) => ({ top, bottom: top + height, height, left: 0, right: 375, width: 375 } as DOMRect);
  Object.defineProperty(viewport, 'clientHeight', { value: 640 });
  Object.defineProperty(viewport, 'scrollHeight', { value: 1400 });
  viewport.getBoundingClientRect = () => rect(0, 640);
  viewport.scrollTo = vi.fn();
  let top = 500;
  mark.getClientRects = () => [rect(top, 50)] as unknown as DOMRectList;
  fireEvent.click(screen.getByRole('button', { name: 'Start follow test' }));
  const bar = container.querySelector<HTMLElement>('.absolute.inset-x-0.z-30')!;
  bar.getBoundingClientRect = () => rect(450, 50);
  act(() => vi.advanceTimersByTime(40));
  expect(viewport.scrollTo).toHaveBeenCalledTimes(1);
  expect(viewport.scrollTo).toHaveBeenCalledWith({ top: 304, behavior: 'smooth' });
  top = 700;
  act(() => { observers.forEach(callback => callback()); vi.advanceTimersByTime(40); });
  expect(viewport.scrollTo).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'action.close' }));
});

it('starts the first sentence from the bottom-bar Play shortcut and restores the shortcut after Close', () => {
  const session = {pause:vi.fn(()=>true),resume:vi.fn(()=>true),cancel:vi.fn()};
  mocks.speak.mockImplementation(()=>session);
  render(<PaginatedReader blocks={[]} onLemmatize={async () => []}
    onPageTranslate={async () => ({})} l1={{ code: 'en' }} l2={{ code: 'es' }} ctx={{}}
    immersive renderBlock={() => <StartSpeech />} renderMeasureBlock={() => null} />);
  const shortcut = screen.getByRole('button',{name:'reader_voice.title'});
  expect(shortcut).toBeTruthy();
  fireEvent.click(shortcut);
  expect(mocks.speak).toHaveBeenCalledWith('Hola mundo.','es',undefined,expect.any(Object));
  expect(screen.queryByRole('button',{name:'reader_voice.title'})).toBeNull();
  expect(screen.getByRole('button',{name:'action.pause'})).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'action.close'}));
  expect(screen.getByRole('button',{name:'reader_voice.title'})).toBeTruthy();
});

it('keeps the pending source navigation active and disables text actions', () => {
  const select = vi.fn();
  const search = vi.fn();
  const ask = vi.fn();
  render(<PaginatedReader source={{ page: 2, totalPages: 3, select }} blocks={[]}
    onLemmatize={async () => []} onPageTranslate={async () => ({})}
    l1={{ code: 'en' }} l2={{ code: 'es' }} ctx={{}} immersive
    immersiveReserve={{ top: 112, bottom: 153 }}
    bottomPanel={<div data-testid="thumbnail-band">Thumbnails</div>}
    pendingContent={<div>Recognizing text</div>}
    onOpenSearch={search} onOpenAskAi={ask} onReRecognize={vi.fn()}
    renderBlock={() => <div>Previous page text</div>} renderMeasureBlock={() => null} />);
  expect(screen.getByTestId('thumbnail-band')).toBeTruthy();
  expect(screen.getByText('Recognizing text')).toBeTruthy();
  expect(screen.queryByText('Previous page text')).toBeNull();
  expect((screen.getByRole('button', {name: 'action.go_to_page'}) as HTMLButtonElement).disabled).toBe(false);
  expect((screen.getByRole('button', {name: 'reader_voice.title'}) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole('button', {name: 'action.search'}) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole('button', {name: 'action.ask_ai'}) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole('button', {name: 'action.more'}) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.keyDown(window, {key: 'ArrowRight'});
  expect(select).toHaveBeenCalledWith(3);
});

it('RTL drag preserves the grab point and moves toward the pointer, committing the latest ratio', () => {
  const { divider } = setup('rtl');
  pointer(divider, 'pointerdown', 410);
  expect(Number(screen.getByTestId('ratio').textContent)).toBeCloseTo(0.6);
  pointer(divider, 'pointermove', 310);
  expect(Number(screen.getByTestId('ratio').textContent)).toBeCloseTo(0.7);
  pointer(divider, 'pointercancel', 100, 2);
  expect(mocks.commit).not.toHaveBeenCalled();
  pointer(divider, 'pointermove', 510);
  expect(Number(screen.getByTestId('ratio').textContent)).toBeCloseTo(0.5);
  pointer(divider, 'pointerup', 510);
  expect(mocks.commit).toHaveBeenCalledWith(expect.closeTo(0.5));
});

it.each(['ltr', 'rtl'] as const)('adjusts the focused %s separator without paging', direction => {
  const { divider } = setup(direction);
  expect(divider.tabIndex).toBe(0);
  expect(divider.getAttribute('aria-orientation')).toBe('vertical');
  expect(divider.getAttribute('aria-valuetext')).toBe('60%');
  fireEvent.keyDown(divider, { key: 'ArrowRight' });
  expect(divider.getAttribute('aria-valuenow')).toBe(direction === 'rtl' ? '55' : '65');
  fireEvent.keyDown(divider, { key: 'ArrowLeft' });
  expect(divider.getAttribute('aria-valuenow')).toBe('60');
  fireEvent.keyDown(divider, { key: 'Home' });
  expect(divider.getAttribute('aria-valuenow')).toBe('30');
  fireEvent.keyDown(divider, { key: 'End' });
  fireEvent.keyDown(divider, { key: 'End' });
  expect(divider.getAttribute('aria-valuenow')).toBe('70');
  expect(mocks.commit).toHaveBeenCalledTimes(4);
  expect(mocks.prev).not.toHaveBeenCalled();
  expect(mocks.next).not.toHaveBeenCalled();
});

it('exposes one control while retaining quiet, draggable gutters and a stable layout', () => {
  const props = { ratio: 0.6, gap: 32, onChange: vi.fn(), onCommit: mocks.commit };
  render(<div><TranslationSplitHandle {...props} /><TranslationSplitHandle {...props} showGrip={false} /></div>);
  const first = screen.getByRole('separator');
  const other = first.nextElementSibling as HTMLDivElement;
  expect(first.style.width).toBe('32px');
  expect(first.style.marginInline).toBe('-12px');
  expect(other.tabIndex).toBe(-1);
  expect(other.getAttribute('aria-hidden')).toBe('true');
  expect(other.children.length).toBe(1);
  other.setPointerCapture = vi.fn();
  other.hasPointerCapture = () => false;
  other.parentElement!.getBoundingClientRect = () => ({ width: 1000 } as DOMRect);
  pointer(other, 'pointerdown', 600);
  pointer(other, 'pointerup', 600);
  expect(mocks.commit).not.toHaveBeenCalled();
  pointer(other, 'pointerdown', 600);
  pointer(other, 'pointermove', 550);
  pointer(other, 'pointerup', 550);
  expect(mocks.commit).toHaveBeenCalledWith(expect.closeTo(0.55));
});
