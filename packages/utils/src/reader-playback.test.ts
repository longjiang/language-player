// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readerSpeechViewport, readerSpeechLineBounds, readerSpeechScrollTarget, readerSpeechSentences, readerSpeechFirstSentences, readerSpeechEmbeddedNextPage, readerSpeechHighlightRange, useReaderPlayback, type ReaderSpeechCallbacks, type ReaderSpeechPage, type ReaderSpeechSession } from './reader-playback';

function setup(session?: ReaderSpeechSession) {
  const speak = vi.fn((_text: string, _code: string, _rate?: number, _callbacks?: ReaderSpeechCallbacks) => session);
  const stop = vi.fn();
  const next = vi.fn();
  const previous = vi.fn();
  const view = renderHook(() => useReaderPlayback(speak, stop, 'es'));
  const page = (n: number, texts: string[], ready = true): ReaderSpeechPage => ({
    page: n, ready, next, previous,
    blocks: texts.map((text, i) => ({ id: String(i), text })),
  });
  act(() => view.result.current.updatePage(page(1, ['one', 'two', 'three'])));
  const done = () => speak.mock.calls.at(-1)?.[3]?.onDone();
  const interrupt = () => speak.mock.calls.at(-1)?.[3]?.onInterrupted();
  return { view, speak, stop, next, previous, page, done, interrupt };
}

describe('continuous reader playback', () => {
  afterEach(() => vi.useRealTimers());
  it('keeps the completed page visible for one second before automatic advance', () => {
    vi.useFakeTimers();
    const { view, speak, next, done, page } = setup();
    act(() => view.result.current.start('2'));
    act(done);
    expect(view.result.current.state?.playing).toBe(true);
    act(() => vi.advanceTimersByTime(999));
    expect(next).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(next).toHaveBeenCalledOnce();
    act(() => view.result.current.updatePage(page(2, ['fresh'])));
    expect(speak.mock.calls.map(c => c[0])).toEqual(['three', 'fresh']);
  });
  it('pauses the end-of-page countdown and resumes without replaying the completed sentence', () => {
    vi.useFakeTimers();
    const { view, speak, next, done } = setup();
    act(() => view.result.current.start('2'));
    act(done);
    act(() => vi.advanceTimersByTime(500));
    act(() => view.result.current.pause());
    act(() => vi.advanceTimersByTime(5000));
    expect(next).not.toHaveBeenCalled();
    expect(view.result.current.state?.playing).toBe(false);
    act(() => view.result.current.toggle());
    expect(speak).toHaveBeenCalledOnce();
    act(() => vi.advanceTimersByTime(1000));
    expect(next).toHaveBeenCalledOnce();
  });
  it('manual next bypasses the delay and cannot double-turn', () => {
    vi.useFakeTimers();
    const { view, next, done } = setup();
    act(() => view.result.current.start('2'));
    act(done);
    act(() => view.result.current.move(1));
    expect(next).toHaveBeenCalledOnce();
    act(() => vi.advanceTimersByTime(2000));
    expect(next).toHaveBeenCalledOnce();
  });
  it('cancels a queued page turn on close or external page change', () => {
    vi.useFakeTimers();
    const { view, next, done, page } = setup();
    act(() => view.result.current.start('2'));
    act(done);
    act(() => view.result.current.close());
    act(() => vi.advanceTimersByTime(2000));
    expect(next).not.toHaveBeenCalled();
    act(() => view.result.current.start('2'));
    act(done);
    act(() => view.result.current.updatePage(page(2, ['other'])));
    act(() => vi.advanceTimersByTime(2000));
    expect(next).not.toHaveBeenCalled();
  });
  it('starts at selected block and waits half a second after completion', () => {
    vi.useFakeTimers();
    const { view, speak, done } = setup();
    act(() => view.result.current.start('1'));
    expect(speak.mock.calls.map(x => x[0])).toEqual(['two']);
    act(done);
    act(() => vi.advanceTimersByTime(499));
    expect(speak.mock.calls.map(x => x[0])).toEqual(['two']);
    act(() => vi.advanceTimersByTime(1));
    expect(speak.mock.calls.map(x => x[0])).toEqual(['two', 'three']);
    expect(view.result.current.state?.id).toBe('2');
  });
  it('pauses a sentence gap, resumes without repeating, and cancels on manual skip or close', () => {
    vi.useFakeTimers();
    const { view, speak, done } = setup();
    act(() => view.result.current.start('0'));
    act(done);
    act(() => vi.advanceTimersByTime(200));
    act(() => view.result.current.pause());
    act(() => vi.advanceTimersByTime(2000));
    expect(speak.mock.calls.map(c => c[0])).toEqual(['one']);
    act(() => view.result.current.toggle());
    act(() => vi.advanceTimersByTime(500));
    expect(speak.mock.calls.map(c => c[0])).toEqual(['one', 'two']);
    act(done);
    act(() => view.result.current.move(1));
    act(() => vi.advanceTimersByTime(500));
    expect(speak.mock.calls.map(c => c[0])).toEqual(['one', 'two', 'three']);
    act(() => view.result.current.start('0'));
    act(done);
    act(() => view.result.current.close());
    act(() => vi.advanceTimersByTime(500));
    expect(speak.mock.calls.at(-1)?.[0]).toBe('one');
    expect(view.result.current.state).toBeNull();
  });
  it('pauses, ignores cancelled callbacks, navigates while paused and resumes selected text', () => {
    const { view, speak, stop, done } = setup();
    act(() => view.result.current.start('0'));
    act(() => view.result.current.pause());
    act(done);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(view.result.current.state?.playing).toBe(false);
    act(() => view.result.current.move(1));
    expect(speak).toHaveBeenCalledTimes(1);
    expect(view.result.current.state?.id).toBe('1');
    act(() => view.result.current.toggle());
    expect(speak.mock.calls.at(-1)?.[0]).toBe('two');
  });
  it('resumes the same native utterance after pausing and advances only on completion', () => {
    vi.useFakeTimers();
    const session = { pause: vi.fn(() => true), resume: vi.fn(() => true), cancel: vi.fn() };
    const { view, speak, stop, done } = setup(session);
    act(() => view.result.current.start('0'));
    act(() => view.result.current.pause());
    expect(session.pause).toHaveBeenCalledOnce();
    expect(stop).not.toHaveBeenCalled();
    act(() => view.result.current.toggle());
    expect(session.resume).toHaveBeenCalledOnce();
    expect(speak).toHaveBeenCalledOnce();
    act(done);
    act(() => vi.advanceTimersByTime(500));
    expect(speak.mock.calls.map(call => call[0])).toEqual(['one', 'two']);
  });
  it('restarts at the last word boundary when native pause is unavailable, without changing the sentence highlight range', () => {
    const { view, speak, stop, page } = setup();
    act(() => view.result.current.updatePage(page(1, ['Uno dos tres cuatro.'])));
    act(() => view.result.current.start('0'));
    act(() => speak.mock.calls[0]![3]!.onBoundary?.(8));
    act(() => view.result.current.pause());
    act(() => speak.mock.calls[0]![3]!.onBoundary?.(13)); // old callback ignored
    act(() => view.result.current.toggle());
    expect(stop).toHaveBeenCalledOnce();
    expect(speak.mock.calls.at(-1)?.[0]).toBe('tres cuatro.');
    expect(view.result.current.state?.text).toBe('Uno dos tres cuatro.');
    // Subsequent fallback uses absolute offsets, not the resumed substring offset.
    act(() => speak.mock.calls[1]![3]!.onBoundary?.(5));
    act(() => view.result.current.pause());
    act(() => view.result.current.toggle());
    expect(speak.mock.calls.at(-1)?.[0]).toBe('cuatro.');
  });
  it('restarts at the last word when another speech action invalidates a native pause', () => {
    const session = { pause: vi.fn(() => true), resume: vi.fn(() => false), cancel: vi.fn() };
    const { view, speak, page } = setup(session);
    act(() => view.result.current.updatePage(page(1, ['Uno dos tres.'])));
    act(() => view.result.current.start('0'));
    act(() => speak.mock.calls[0]![3]!.onBoundary?.(4));
    act(() => view.result.current.pause());
    act(() => view.result.current.toggle());
    expect(speak.mock.calls.at(-1)?.[0]).toBe('dos tres.');
  });
  it('cancels a native paused utterance on close or manual sentence change', () => {
    const session = { pause: vi.fn(() => true), resume: vi.fn(() => true), cancel: vi.fn() };
    const { view, speak } = setup(session);
    act(() => view.result.current.start('0'));
    act(() => view.result.current.pause());
    act(() => view.result.current.move(1));
    expect(session.cancel).toHaveBeenCalledOnce();
    act(() => view.result.current.toggle());
    expect(speak.mock.calls.at(-1)?.[0]).toBe('two');
    act(() => view.result.current.pause());
    act(() => view.result.current.close());
    expect(session.cancel).toHaveBeenCalledTimes(2);
    expect(view.result.current.state).toBeNull();
  });
  it('moves backward across pages, keeps the highlight on the last block of the previous page', () => {
    const { view, speak, previous, page } = setup();
    act(() => view.result.current.start('0'));
    act(() => view.result.current.move(-1));
    expect(previous).toHaveBeenCalledOnce();
    act(() => view.result.current.updatePage(page(0, ['earlier', 'last'])));
    expect(speak.mock.calls.at(-1)?.[0]).toBe('last');
    expect(view.result.current.state?.page).toBe(0);
  });
  it('waits for fresh text across an OCR child unmount and skips cancelled/stale events', () => {
    vi.useFakeTimers();
    const { view, speak, next, page, done } = setup();
    act(() => view.result.current.start('2'));
    act(done);
    act(() => vi.advanceTimersByTime(1000));
    expect(next).toHaveBeenCalledOnce();
    act(() => view.result.current.detach());
    act(() => view.result.current.updatePage(page(2, ['stale'], false)));
    expect(speak).toHaveBeenCalledTimes(1);
    expect(view.result.current.waiting).toBe(true);
    act(() => view.result.current.updatePage(page(2, ['fresh'])));
    expect(speak.mock.calls.at(-1)?.[0]).toBe('fresh');
    expect(view.result.current.waiting).toBe(false);
  });
  it('prepares PDF text before flipping and ignores a cancelled preparation', async () => {
    vi.useFakeTimers();
    const { view, next, page, done, speak } = setup();
    let resolve!: (ready: boolean) => void;
    const prepare = vi.fn(() => new Promise<boolean>(r => { resolve = r; }));
    act(() => view.result.current.updatePage({ ...page(1, ['current']), prepare }));
    act(() => view.result.current.start('0'));
    act(done);
    act(() => vi.advanceTimersByTime(1000));
    expect(prepare).toHaveBeenCalledWith(2);
    expect(next).not.toHaveBeenCalled();
    await act(async () => { resolve(true); });
    expect(next).toHaveBeenCalledOnce();
    act(() => view.result.current.updatePage(page(2, ['next'])));
    expect(speak.mock.calls.at(-1)?.[0]).toBe('next');

    act(() => view.result.current.updatePage({ ...page(2, ['next']), prepare }));
    act(done);
    act(() => vi.advanceTimersByTime(1000));
    act(() => view.result.current.close());
    await act(async () => { resolve(true); });
    expect(next).toHaveBeenCalledOnce();
  });
  it('does not flip if adjacent text preparation fails', async () => {
    vi.useFakeTimers();
    const { view, next, page, done } = setup();
    act(() => view.result.current.updatePage({ ...page(1, ['current']), prepare: async () => false }));
    act(() => view.result.current.start('0'));
    await act(async () => { done(); vi.advanceTimersByTime(1000); });
    expect(next).not.toHaveBeenCalled();
    expect(view.result.current.state?.playing).toBe(false);
  });
  it('does not double-advance when a paragraph finishes during a Next tap', () => {
    const { view, speak, done, next, page } = setup();
    act(() => view.result.current.updatePage(page(1, ['first', 'last'])));
    act(() => view.result.current.start('0'));
    const touched = view.result.current.state;
    act(done);
    act(() => view.result.current.move(1, false, touched));
    expect(speak.mock.calls.map(call => call[0])).toEqual(['first', 'last']);
    expect(next).not.toHaveBeenCalled();
    expect(view.result.current.state?.id).toBe('1');
  });
  it('does not advance on error or external interruption', () => {
    const { view, speak, interrupt, next } = setup();
    act(() => view.result.current.start('2'));
    act(interrupt);
    expect(view.result.current.state?.playing).toBe(false);
    expect(next).not.toHaveBeenCalled();
    expect(speak).toHaveBeenCalledOnce();
  });
  it('manual navigation or close clears highlight and invalidates old callbacks', () => {
    const { view, speak, stop, page, done } = setup();
    act(() => view.result.current.start('0'));
    act(() => view.result.current.updatePage(page(2, ['other'])));
    expect(view.result.current.state).toBeNull();
    expect(stop).toHaveBeenCalledOnce();
    act(done);
    expect(speak).toHaveBeenCalledOnce();
    act(() => view.result.current.start('0'));
    act(() => view.result.current.close());
    expect(view.result.current.state).toBeNull();
  });
  it('ends cleanly when no page remains', () => {
    const { view, speak, done, page } = setup();
    act(() => view.result.current.updatePage({ ...page(1, ['last']), next: undefined }));
    act(() => view.result.current.start('0'));
    act(done);
    expect(view.result.current.state).toBeNull();
    expect(speak).toHaveBeenCalledOnce();
  });
});

describe('quiet read-aloud scrolling', () => {
  it('leaves comfortably visible blocks alone', () => {
    expect(readerSpeechScrollTarget(300, 100, 0, 1000)).toBeNull();
  });
  it('centers at the upper and lower edges', () => {
    expect(readerSpeechScrollTarget(1050, 100, 1000, 1000)).toBe(600);
    expect(readerSpeechScrollTarget(1900, 50, 1000, 1000)).toBe(1425);
  });
  it('computes the comfort zone above the controls and leaves room for the last line', () => {
    const { visible, tail } = readerSpeechViewport(640, 130, 240, 1300);
    expect(visible).toBe(530);
    expect(tail).toBe(375);
    const target = readerSpeechScrollTarget(1270, 30, 660, visible, 1300 + tail - 640);
    expect(target).toBe(1020);
    expect(1270 + 30 - target!).toBeLessThan(visible);
    expect(readerSpeechViewport(640, 240, 240, 300)).toEqual({ visible: 640, tail: 0 });
  });
  it('uses actual source line offsets rather than translation height or uniform character widths', () => {
    const lines = [{ y: 0, height: 24, start: 0, end: 9 }, { y: 24, height: 24, start: 9, end: 40 }, { y: 48, height: 24, start: 40, end: 49 }];
    expect(readerSpeechLineBounds(lines, { start: 8, end: 10 }, 49)).toEqual({ top: 0, height: 48 });
    expect(readerSpeechLineBounds(lines, { start: 35, end: 39 }, 49)).toEqual({ top: 24, height: 24 });
    expect(readerSpeechLineBounds([], { start: 35, end: 39 }, 49)).toBeNull();
  });
  it('does not repeatedly center oversized text', () => {
    expect(readerSpeechScrollTarget(200, 900, 0, 1000)).toBeNull();
    expect(readerSpeechScrollTarget(1100, 900, 0, 1000)).toBe(950);
  });
});

describe('sentence-level reader playback', () => {
  it('retains exact trimmed source ranges across sentence punctuation', () => {
    const text = 'Hola.  ¿Cómo estás? ¡Bien!';
    const sentences = readerSpeechSentences('7', text);
    expect(sentences.map(x => x.text)).toEqual(['Hola.', '¿Cómo estás?', '¡Bien!']);
    expect(sentences.every(s => text.slice(s.start, s.end) === s.text)).toBe(true);
    expect(sentences.map(x => x.blockId)).toEqual(['7', '7', '7']);
    expect(readerSpeechSentences('1', '你好。再见！').map(x => x.text)).toEqual(['你好。', '再见！']);
  });
  it('starts from the sentence containing the selected source offset', () => {
    const { view, speak, next } = setup();
    const text = 'One sentence. Another sentence. Last sentence.';
    act(() => view.result.current.updatePage({ page: 1, ready: true, next, blocks: readerSpeechSentences('0', text) }));
    act(() => view.result.current.startBlock('0', text.indexOf('Another') + 4));
    expect(speak.mock.calls.at(-1)?.[0]).toBe('Another sentence.');
    expect(next).not.toHaveBeenCalled();
  });
  it('starts at the clicked block and skips sentences before turning a page', () => {
    const { view, speak, next } = setup();
    act(() => view.result.current.updatePage({ page: 1, ready: true, next, blocks: [
      ...readerSpeechSentences('0', 'One sentence. Another sentence.'),
      ...readerSpeechSentences('1', 'Third sentence. Final sentence.'),
    ] }));
    act(() => view.result.current.startBlock('0'));
    act(() => view.result.current.move(1));
    expect(view.result.current.state?.blockId).toBe('0');
    expect(view.result.current.state?.text).toBe('Another sentence.');
    act(() => view.result.current.move(1));
    expect(view.result.current.state?.blockId).toBe('1');
    act(() => view.result.current.move(-1));
    expect(view.result.current.state?.text).toBe('Another sentence.');
    expect(next).not.toHaveBeenCalled();
    expect(speak.mock.calls.map(c => c[0])).toEqual(['One sentence.', 'Another sentence.', 'Third sentence.', 'Another sentence.']);
  });
});


it('reports current-audio loading, gives a ready rolling next-sentence window and ignores stale loading callbacks', () => {
  const { view, speak } = setup();
  act(() => view.result.current.start('0'));
  const first = speak.mock.calls[0]![3]!;
  expect(first.nextTexts).toEqual(['two','three']);
  act(() => first.onLoading?.(true));
  expect(view.result.current.audioLoading).toBe(true);
  act(() => view.result.current.pause());
  expect(view.result.current.audioLoading).toBe(false);
  act(() => first.onLoading?.(true));
  expect(view.result.current.audioLoading).toBe(false);
  act(() => view.result.current.toggle());
  const resumed = speak.mock.calls.at(-1)![3]!;
  act(() => resumed.onLoading?.(true));
  expect(view.result.current.audioLoading).toBe(true);
  act(() => view.result.current.move(1));
  expect(view.result.current.audioLoading).toBe(false);
  const second = speak.mock.calls.at(-1)![3]!;
  expect(second.nextTexts).toEqual(['three']);
  act(() => resumed.onLoading?.(true));
  expect(view.result.current.audioLoading).toBe(false);
  act(() => view.result.current.close());
  expect(view.result.current.audioLoading).toBe(false);
});

it('fills the three-sentence window across the known adjacent page', () => {
  vi.useFakeTimers();
  try {
    const { view, speak, next, page, done } = setup();
    const prepare = vi.fn(async () => true);
    act(() => view.result.current.updatePage({
      ...page(1, ['one', 'last']), nextPageFirstSentences: ['Next page first.', 'Next page second.', 'Next page third.'], prepare,
    }));
    act(() => view.result.current.start('0'));
    expect(speak.mock.calls[0]?.[3]?.nextTexts).toEqual(['last','Next page first.','Next page second.']);
    act(done);
    act(() => vi.advanceTimersByTime(500));
    expect(speak.mock.calls.map(call => [call[0], call[3]?.nextTexts])).toEqual([
      ['one', ['last','Next page first.','Next page second.']], ['last', ['Next page first.','Next page second.','Next page third.']],
    ]);
    // Supplying a hint does not start another utterance, request OCR, turn
    // the page or advance the visible progress before current speech ends.
    expect(next).not.toHaveBeenCalled();
    expect(prepare).not.toHaveBeenCalled();
    expect(view.result.current.state).toMatchObject({page: 1, text: 'last', playing: true});
    act(() => view.result.current.close());
    act(done); // late completion must not navigate
    act(() => vi.advanceTimersByTime(1000));
    expect(next).not.toHaveBeenCalled();
    expect(prepare).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it('does not offer adjacent text for no navigation, unready or mismatched pages', () => {
  const { view, speak, page, next } = setup();
  const last = page(1, ['last']).blocks[0]!;
  const hint = { nextPageFirstSentences: ['Never synthesize.'] };
  act(() => view.result.current.updatePage({ ...page(1, ['last']), ...hint, next: undefined }));
  act(() => view.result.current.start('0'));
  expect(speak.mock.calls.at(-1)?.[3]?.nextTexts).toBeUndefined();
  act(() => view.result.current.close());
  act(() => view.result.current.updatePage({ ...page(1, ['last'], false), ...hint, next }));
  act(() => view.result.current.play(last, 1, true));
  expect(speak.mock.calls.at(-1)?.[3]?.nextTexts).toBeUndefined();
  act(() => view.result.current.updatePage({ ...page(1, ['last']), ...hint, next }));
  act(() => view.result.current.play(last, 2, true));
  expect(speak.mock.calls.at(-1)?.[3]?.nextTexts).toBeUndefined();
});

it('offers only the immediate known embedded source spread with foreground parsing', () => {
  const pages = [{embeddedText:'Current.'}, {embeddedText:'  First next. Second next.\n\nThird next. Fourth next.'}, {}, {embeddedText:'Later.'}];
  const parse = vi.fn((text:string) => text.split(/\n\n+/).map(value=>({kind:'text',text:value})));
  const hint=readerSpeechEmbeddedNextPage(pages,1,parse);
  expect(hint).toEqual(parse(pages[1]!.embeddedText!).flatMap((block,index)=>readerSpeechSentences(String(index),block.text)).slice(0,3).map(x=>x.text));
  expect(hint).toEqual(['First next.','Second next.','Third next.']);
  parse.mockClear();
  expect(readerSpeechEmbeddedNextPage(pages,2,parse)).toBeUndefined();
  expect(readerSpeechEmbeddedNextPage(pages,4,parse)).toBeUndefined();
  expect(readerSpeechEmbeddedNextPage(undefined,1,parse)).toBeUndefined();
  expect(readerSpeechEmbeddedNextPage(pages,0,parse)).toBeUndefined();
  expect(parse).not.toHaveBeenCalled();
  expect(readerSpeechEmbeddedNextPage(pages,1,()=>{throw Error('bad embedded text');})).toBeUndefined();
});

it('extracts the first speakable sentences of a known page without looking beyond it', () => {
  expect(readerSpeechFirstSentences([
    { kind: 'markdown', text: 'Not speech.' },
    { kind: 'text', text: '  ' },
    { kind: 'text', text: ' First sentence. Second sentence. Third sentence. Fourth sentence.' },
  ])).toEqual(['First sentence.','Second sentence.','Third sentence.']);
  expect(readerSpeechFirstSentences([{kind:'image'}, {kind:'markdown'}])).toBeUndefined();
});

it('starts only the first sentence of the ready current page and ignores repeated start taps', () => {
  const {view, speak, page} = setup();
  act(()=>view.result.current.startFirst(2));
  expect(speak).not.toHaveBeenCalled();
  act(()=>view.result.current.updatePage(page(2,['fresh','later'],false)));
  act(()=>view.result.current.startFirst(2));
  expect(speak).not.toHaveBeenCalled();
  act(()=>view.result.current.updatePage(page(2,['fresh','later'])));
  act(()=>view.result.current.startFirst(2));
  act(()=>view.result.current.startFirst(2));
  expect(speak.mock.calls.map(c=>c[0])).toEqual(['fresh']);
});

describe('automatic ten-page safety cap', () => {
  afterEach(() => vi.useRealTimers());
  it('counts the starting page, pauses on page ten, and starts a new run on deliberate play', () => {
    vi.useFakeTimers();
    const { view, speak, done, page, next } = setup();
    act(() => view.result.current.updatePage({...page(5, ['page 5']), nextPageFirstSentences: ['page 6']}));
    act(() => view.result.current.start('0'));
    for (let n = 5; n < 14; n++) {
      act(done);
      act(() => vi.advanceTimersByTime(1000));
      act(() => view.result.current.updatePage({...page(n + 1, [`page ${n+1}`]), nextPageFirstSentences: [`page ${n+2}`]}));
    }
    expect(speak).toHaveBeenCalledTimes(10);
    expect(next).toHaveBeenCalledTimes(9);
    expect(speak.mock.calls.slice(0,9).map(call => call[3]?.nextTexts)).toEqual(Array.from({length:9}, (_,i)=>[`page ${i+6}`]));
    expect(speak.mock.calls.at(-1)?.[3]?.nextTexts).toBeUndefined();
    const prepare = vi.fn(async () => true);
    act(() => view.result.current.updatePage({...page(14, ['page 14']), prepare}));
    const endCallback = speak.mock.calls.at(-1)?.[3]?.onDone;
    act(done);
    expect(view.result.current.state).toMatchObject({page:14,playing:false});
    act(() => vi.advanceTimersByTime(100_000));
    act(() => endCallback?.());
    expect(prepare).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(9);
    act(() => view.result.current.updatePage(page(14, ['page 14'])));
    act(() => view.result.current.toggle());
    expect(speak).toHaveBeenCalledTimes(10);
    act(() => vi.advanceTimersByTime(1000));
    act(() => view.result.current.updatePage(page(15, ['page 15'])));
    expect(next).toHaveBeenCalledTimes(10);
    expect(speak.mock.calls.at(-1)?.[0]).toBe('page 15');
  });
  it('does not count repeated sentences as pages, and deliberate next works at the cap', () => {
    vi.useFakeTimers();
    const { view, speak, done, page, next } = setup();
    act(() => view.result.current.updatePage(page(1, ['first','last'])));
    act(() => view.result.current.start('0'));
    for (let n=1; n<=10; n++) {
      act(done);
      act(()=>vi.advanceTimersByTime(500));
      expect(view.result.current.state?.id).toBe('1');
      act(done);
      act(()=>vi.advanceTimersByTime(1000));
      if (n<10) act(()=>view.result.current.updatePage(page(n+1,['first','last'])));
    }
    expect(speak).toHaveBeenCalledTimes(20);
    expect(next).toHaveBeenCalledTimes(9);
    expect(view.result.current.state).toMatchObject({page:10,playing:false});
    act(()=>view.result.current.move(1));
    expect(next).toHaveBeenCalledTimes(10);
    act(()=>view.result.current.updatePage(page(11,['new run'])));
    expect(view.result.current.state).toMatchObject({page:11,playing:false});
    act(()=>view.result.current.toggle());
    expect(speak.mock.calls.at(-1)?.[0]).toBe('new run');
  });
  it('counts skipped empty pages and never navigates to page eleven', () => {
    vi.useFakeTimers();
    const { view, done, page, next } = setup();
    act(()=>view.result.current.start('2'));
    act(done);
    act(()=>vi.advanceTimersByTime(1000));
    for (let n=2;n<=10;n++) act(()=>view.result.current.updatePage(page(n,[])));
    expect(next).toHaveBeenCalledTimes(9);
    expect(view.result.current.state).toBeNull();
  });
});


it('keeps a paused sentence highlight only on its matching current page and block', () => {
  const block={id:'0:1',blockId:'0',text:'hola',start:3,end:7,page:2,playing:true};
  expect(readerSpeechHighlightRange(block,false,2,'0')).toEqual({start:3,end:7});
  expect(readerSpeechHighlightRange({...block,playing:false},false,2,'0')).toEqual({start:3,end:7});
  expect(readerSpeechHighlightRange(block,true,2,'0')).toBeUndefined();
  expect(readerSpeechHighlightRange(block,false,3,'0')).toBeUndefined();
  expect(readerSpeechHighlightRange(block,false,2,'1')).toBeUndefined();
  expect(readerSpeechHighlightRange(null,false,2,'0')).toBeUndefined();
});


it('supports idempotent remote play/pause without a double toggle',()=>{
 const {view,speak}=setup();act(()=>view.result.current.start('0'));
 act(()=>{view.result.current.pause();view.result.current.pause();});
 expect(view.result.current.state?.playing).toBe(false);
 act(()=>{view.result.current.resume();view.result.current.resume();});
 expect(view.result.current.state?.playing).toBe(true);
 expect(speak.mock.calls.map(c=>c[0])).toEqual(['one','one']);
});
it('interrupt cancels a native utterance, keeps sentence, ignores stale completion',()=>{
 const session={pause:vi.fn(()=>true),resume:vi.fn(()=>true),cancel:vi.fn()};
 const {view,speak,done}=setup(session);act(()=>view.result.current.start('1'));
 act(()=>view.result.current.interrupt());
 expect(session.pause).toHaveBeenCalledOnce();expect(session.cancel).toHaveBeenCalledOnce();
 expect(view.result.current.state).toMatchObject({id:'1',playing:false});act(done);
 expect(view.result.current.state?.id).toBe('1');act(()=>view.result.current.resume());
 expect(session.resume).not.toHaveBeenCalled();expect(speak.mock.calls.map(c=>c[0])).toEqual(['two','two']);
});
