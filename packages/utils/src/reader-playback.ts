'use client';

import { useEffect, useRef, useState } from 'react';
import { segmentSentences } from './sentence-map';

export interface ReaderSpeechCallbacks {
  onDone: () => void;
  onInterrupted: () => void;
  /** Optional cloud-generation state for the current sentence. */
  onLoading?: (loading: boolean) => void;
  /** Ordered lookahead of up to three sentences, including an exact known next page. */
  nextTexts?: readonly string[];
  /** UTF-16 offset of the word about to be spoken, relative to this utterance. */
  onBoundary?: (charIndex: number) => void;
}
/** An utterance-owned handle; a superseded handle cannot affect other speech. */
export interface ReaderSpeechSession {
  pause: () => boolean;
  resume: () => boolean;
  cancel: () => void;
}
export interface ReaderSpeechBlock {
  id: string;
  text: string;
  /** Display block ID and exact source character range for this sentence. */
  blockId?: string;
  start?: number;
  end?: number;
}
export function readerSpeechSentences(blockId: string, text: string): ReaderSpeechBlock[] {
  return segmentSentences(text).flatMap((range, i) => {
    const raw = text.slice(range.start, range.end);
    const spoken = raw.trim();
    if (!spoken) return [];
    const start = range.start + raw.indexOf(spoken);
    return [{ id: `${blockId}:${i}`, blockId, start, end: start + spoken.length, text: spoken }];
  });
}
export const READER_SPEECH_LOOKAHEAD = 3;
/** First speakable sentences of an already known page, using exactly the
 * same segmentation as the reader. Never asks for text or skips pages. */
export function readerSpeechFirstSentences(blocks: readonly { kind: string; text?: string }[]): string[] | undefined {
  const texts: string[] = [];
  for (const block of blocks) {
    if (block.kind !== 'text' || !block.text?.trim()) continue;
    for (const sentence of readerSpeechSentences('next', block.text)) {
      texts.push(sentence.text);
      if (texts.length === READER_SPEECH_LOOKAHEAD) return texts;
    }
  }
  return texts.length ? texts : undefined;
}

/** A source-indexed illustrated EPUB has no pagination window, but its
 * immediate next spread may already carry the exact Clean Text in the
 * opened archive. The caller supplies the same synchronous block parser
 * used for foreground display; never advance over a missing/image-only page. */
export function readerSpeechEmbeddedNextPage(
  pages: readonly { embeddedText?: string | null }[] | undefined,
  currentPage: number,
  parseBlocks: (embeddedText: string) => readonly { kind: string; text?: string }[],
): string[] | undefined {
  if (!pages || !Number.isInteger(currentPage) || currentPage < 1 || currentPage >= pages.length) return undefined;
  const text = pages[currentPage]?.embeddedText;
  if (!text?.trim()) return undefined;
  try { return readerSpeechFirstSentences(parseBlocks(text)); }
  catch { return undefined; }
}

export interface ReaderSpeechPage {
  page: number;
  ready: boolean;
  blocks: ReaderSpeechBlock[];
  /** First speakable sentences of the immediate next page if its measured
   * pagination or exact embedded source text is known without retrieval, OCR
   * or measurement. */
  nextPageFirstSentences?: readonly string[];
  previous?: () => void;
  next?: () => void;
  prepare?: (page: number) => Promise<boolean>;
}
type State = (ReaderSpeechBlock & { page: number; playing: boolean }) | null;
interface Controls {
  close(): void;
  play(block: ReaderSpeechBlock, page: number, playing: boolean, offset?: number): void;
  start(id: string): void;
  startFirst(expectedPage: number): void;
  startBlock(blockId: string, offset?: number): void;
  pause(): void;
  resume(): void;
  interrupt(): void;
  toggle(): void;
  move(direction: -1 | 1, completed?: boolean, expected?: State): void;
  requestTurn(page: ReaderSpeechPage, direction: -1 | 1, playing: boolean, automatic?: boolean): void;
  scheduleGap(): void;
  updatePage(page: ReaderSpeechPage): void;
  detach(): void;
}
type Pending = { from: number; direction: -1 | 1; playing: boolean; preparing: boolean; automatic: boolean };
export const MAX_AUTOMATIC_READER_PAGES = 10;
type Speak = (text: string, code: string, rate?: number, callbacks?: ReaderSpeechCallbacks) => ReaderSpeechSession | void;

/** Reader chrome may already have an in-flow/reserved strip. Count only the
 * part overlapping the actual scroll viewport. A temporary tail on long
 * speech pages gives the final line room to reach the comfort zone. */
export function readerSpeechViewport(viewport: number, reservedBottom: number, overlayTopFromBottom: number, contentHeight: number) {
  const obstruction = Math.max(0, overlayTopFromBottom - reservedBottom);
  const visible = Math.max(0, viewport - obstruction);
  const tail = visible > 0 && contentHeight > visible
    ? Math.ceil(Math.max(0, viewport - contentHeight) + obstruction + visible / 2)
    : 0;
  return { visible, tail };
}

/** Natural Reading source lines: prefer exact offsets when the renderer
 * supplies them; otherwise use the measured line grid (native ruby). */
export function readerSpeechLineBounds(lines: readonly { y: number; height: number; start?: number; end?: number }[], range: { start: number; end: number }, length: number) {
  if (!lines.length || length <= 0) return null;
  const exact = lines.filter(line => line.start !== undefined && line.end !== undefined && line.start < range.end && line.end > range.start);
  const first = exact[0] ?? lines[Math.min(lines.length - 1, Math.floor(range.start / length * lines.length))]!;
  const last = exact[exact.length - 1] ?? lines[Math.min(lines.length - 1, Math.floor(Math.max(range.start, range.end - 1) / length * lines.length))]!;
  return { top: first.y, height: last.y + last.height - first.y };
}

/** Center only on crossing the comfort zone; return null for no scroll. */
export function readerSpeechScrollTarget(top: number, height: number, scroll: number, viewport: number, maxScroll = Infinity): number | null {
  if (viewport <= 0 || height <= 0) return null;
  const inset = viewport * 0.15;
  if (height > viewport * 0.7) {
    if (top >= scroll + inset && top <= scroll + viewport - inset) return null;
    const target = Math.min(maxScroll, Math.max(0, top - inset));
    return Math.abs(target - scroll) < 2 ? null : target;
  }
  if (top >= scroll + inset && top + height <= scroll + viewport - inset) return null;
  const target = Math.min(maxScroll, Math.max(0, top + height / 2 - viewport / 2));
  return Math.abs(target - scroll) < 2 ? null : target;
}

/** Shared session state. Reader pages attach real text after pagination/OCR. */
export function useReaderPlayback(speak: Speak, stop: () => void, language: string) {
  const [state, setState] = useState<State>(null);
  const [waiting, setWaiting] = useState(false);
  const [audioLoading, setAudioLoading] = useState(false);
  const current = useRef<State>(null);
  const pageRef = useRef<ReaderSpeechPage | null>(null);
  const pending = useRef<Pending | null>(null);
  const gap = useRef<'sentence' | 'page' | null>(null);
  const gapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const generation = useRef(0);
  const session = useRef<ReaderSpeechSession | null>(null);
  const pausedNative = useRef(false);
  const spokenOffset = useRef(0);
  // Count page visits, not unique numbers, so backward/blank-page loops cannot
  // let an unattended playback run keep fetching text indefinitely.
  const runPages = useRef(0);
  const limitReached = useRef(false);
  const engine = useRef({ speak, stop, language });
  engine.current = { speak, stop, language };

  const cancelUtterance = (fallbackStop: boolean) => {
    const owned = session.current;
    session.current = null;
    pausedNative.current = false;
    if (owned) owned.cancel();
    else if (fallbackStop) engine.current.stop();
  };

  const clearGap = (discard = true) => {
    if (gapTimer.current !== null) clearTimeout(gapTimer.current);
    gapTimer.current = null;
    if (discard) gap.current = null;
  };

  // A single stable controller is shared by the reader and asynchronous callbacks.
  const controls = useRef<Controls>({
    close() {
      generation.current++;
      const playing = current.current?.playing && !pending.current && !gap.current;
      clearGap();
      pending.current = null;
      runPages.current = 0;
      limitReached.current = false;
      current.current = null;
      setState(null);
      setWaiting(false);
      setAudioLoading(false);
      cancelUtterance(!!playing);
    },
    play(block: ReaderSpeechBlock, page: number, playing: boolean, offset = 0) {
      const serial = ++generation.current;
      const wasPlaying = current.current?.playing && !pending.current && !gap.current;
      clearGap();
      pending.current = null;
      setWaiting(false);
      setAudioLoading(false);
      const next = { ...block, page, playing };
      current.current = next;
      setState(next);
      const base = offset >= 0 && offset < block.text.length ? offset : 0;
      spokenOffset.current = base;
      if (!playing) {
        cancelUtterance(!!wasPlaying);
        return;
      }
      // Each speech engine replaces its own prior utterance (with Safari's
      // cancellation delay). Keep the old handle out of subsequent controls.
      session.current = null;
      pausedNative.current = false;
      try {
        const readyPage = pageRef.current;
        const blockIndex = readyPage?.ready && readyPage.page === page
          ? readyPage.blocks.findIndex(candidate => candidate.id === block.id && candidate.text === block.text) : -1;
        const following = blockIndex >= 0 && readyPage
          ? readyPage.blocks.slice(blockIndex + 1, blockIndex + 1 + READER_SPEECH_LOOKAHEAD).map(item => item.text)
          : [];
        if (blockIndex >= 0 && readyPage?.next && runPages.current < MAX_AUTOMATIC_READER_PAGES) {
          following.push(...(readyPage.nextPageFirstSentences ?? []).slice(0, READER_SPEECH_LOOKAHEAD - following.length));
        }
        const nextTexts = following.length ? following : undefined;
        const handle = engine.current.speak(block.text.slice(base), engine.current.language, undefined, {
          nextTexts,
          onLoading: loading => {
            if (serial === generation.current) setAudioLoading(loading && !!current.current?.playing);
          },
          onDone: () => {
            if (serial !== generation.current) return;
            setAudioLoading(false);
            session.current = null;
            pausedNative.current = false;
            if (current.current?.playing) controls.current.move(1, true);
          },
          onInterrupted: () => {
            if (serial !== generation.current || !current.current) return;
            setAudioLoading(false);
            session.current = null;
            pausedNative.current = false;
            const paused = { ...current.current, playing: false };
            current.current = paused;
            setState(paused);
          },
          onBoundary: (charIndex) => {
            const absolute = base + charIndex;
            if (serial === generation.current && Number.isInteger(charIndex) &&
                charIndex >= 0 && absolute < block.text.length) {
              spokenOffset.current = Math.max(spokenOffset.current, absolute);
            }
          },
        });
        if (serial === generation.current && current.current?.playing) session.current = handle ?? null;
      } catch {
        controls.current.pause();
      }
    },
    start(id: string) {
      const page = pageRef.current;
      const block = page?.blocks.find(b => b.id === id);
      if (page?.ready && block) {
        runPages.current = 1;
        limitReached.current = false;
        controls.current.play(block, page.page, true);
      }
    },
    startFirst(expectedPage: number) {
      const page = pageRef.current;
      if (current.current || !page?.ready || page.page !== expectedPage) return;
      const first = page.blocks[0];
      if (first) controls.current.start(first.id);
    },
    startBlock(blockId: string, offset = 0) {
      const sentences = pageRef.current?.blocks.filter(b => b.blockId === blockId) ?? [];
      const item = sentences.find(b => (b.end ?? Infinity) > offset) ?? sentences.at(-1);
      if (item) controls.current.start(item.id);
    },
    pause() {
      const active = current.current;
      if (!active || !active.playing) return;
      const next = { ...active, playing: false };
      setAudioLoading(false);
      current.current = next;
      setState(next);
      if (gap.current) clearGap(false);
      else if (pending.current) pending.current.playing = false;
      else if (session.current?.pause()) pausedNative.current = true;
      else {
        generation.current++;
        cancelUtterance(true);
      }
    },
    resume() {
      if (current.current && !current.current.playing) controls.current.toggle();
    },
    interrupt() {
      const active = current.current;
      if (!active) return;
      // Keep the same sentence/boundary but discard an interrupted native
      // utterance, so OS auto-resume cannot speak after a call/headset loss.
      const hadUtterance = !gap.current && !pending.current;
      controls.current.pause();
      if (hadUtterance && session.current) {
        generation.current++;
        cancelUtterance(false);
      }
    },
    toggle() {
      const active = current.current;
      if (!active) return;
      if (active.playing) controls.current.pause();
      else if (gap.current) {
        // At the safety cap this is an explicit new run: the completed page
        // stays visible and the next page becomes page one, not a replay.
        if (limitReached.current) {
          runPages.current = 0;
          limitReached.current = false;
        }
        current.current = { ...active, playing: true };
        setState(current.current);
        controls.current.scheduleGap();
      } else if (pending.current) {
        pending.current.playing = true;
        current.current = { ...active, playing: true };
        setState(current.current);
      } else {
        if (pausedNative.current) {
          current.current = { ...active, playing: true };
          setState(current.current);
          pausedNative.current = false;
          if (session.current?.resume()) return;
        }
        controls.current.play(active, active.page, true, spokenOffset.current);
      }
    },
    move(direction: -1 | 1, completed = false, expected?: State) {
      const active = current.current;
      const page = pageRef.current;
      if (!active || !page || pending.current || active.page !== page.page) return;
      // The speech completion may arrive during a touch (pointer-down → click).
      // A skip intended for a previously highlighted paragraph must not skip again.
      if (expected && (expected.page !== active.page || expected.id !== active.id || expected.text !== active.text)) return;
      if (!page.ready) return;
      const index = page.blocks.findIndex(b => b.id === active.id);
      if (index < 0) { controls.current.close(); return; }
      const target = page.blocks[index + direction];
      if (target) {
        if (completed && direction === 1) {
          generation.current++;
          gap.current = 'sentence';
          controls.current.scheduleGap();
        } else controls.current.play(target, page.page, active.playing);
        return;
      }
      const navigate = direction === 1 ? page.next : page.previous;
      if (!navigate) {
        if (completed) controls.current.close();
        return;
      }
      generation.current++;
      if (completed && direction === 1) {
        gap.current = 'page';
        if (runPages.current >= MAX_AUTOMATIC_READER_PAGES) {
          limitReached.current = true;
          controls.current.pause();
        } else controls.current.scheduleGap();
        return;
      }
      const ended = gap.current;
      // A deliberate cross-page skip starts a fresh run at its destination.
      if (!completed) { runPages.current = 0; limitReached.current = false; }
      clearGap();
      if (!completed && !ended) cancelUtterance(active.playing);
      controls.current.requestTurn(page, direction, active.playing);
    },
    scheduleGap() {
      clearGap(false);
      const serial = generation.current;
      const kind = gap.current;
      if (!kind) return;
      gapTimer.current = setTimeout(() => {
        gapTimer.current = null;
        const active = current.current;
        const page = pageRef.current;
        if (gap.current !== kind || serial !== generation.current || !active?.playing) return;
        if (!page?.ready || page.page !== active.page) {
          controls.current.pause();
          return;
        }
        if (kind === 'sentence') {
          const index = page.blocks.findIndex(b => b.id === active.id && b.text === active.text);
          const next = index >= 0 ? page.blocks[index + 1] : undefined;
          if (next) { controls.current.play(next, page.page, true); return; }
          controls.current.pause();
          return;
        }
        if (!page.next) { controls.current.pause(); return; }
        clearGap();
        controls.current.requestTurn(page, 1, true, true);
      }, kind === 'sentence' ? 500 : 1000);
    },
    requestTurn(page, direction, playing, automatic = false) {
      const navigate = direction === 1 ? page.next : page.previous;
      if (!navigate) { controls.current.close(); return; }
      const transition = { from: page.page, direction, playing, preparing: !!page.prepare, automatic };
      pending.current = transition;
      setAudioLoading(false);
      setWaiting(true);
      if (!page.prepare) { navigate(); return; }
      // Keep the current page visible while OCR/cache retrieval finishes.
      void page.prepare(page.page + direction).then(ready => {
        if (pending.current !== transition) return;
        if (pageRef.current?.page !== page.page) { controls.current.close(); return; }
        if (ready) { transition.preparing = false; navigate(); return; }
        // No page turn on failure; retain a paused block so Next can retry.
        pending.current = null;
        setWaiting(false);
        if (current.current) {
          current.current = { ...current.current, playing: false };
          setState(current.current);
        }
      }).catch(() => {
        if (pending.current !== transition) return;
        pending.current = null;
        setWaiting(false);
        if (current.current) {
          current.current = { ...current.current, playing: false };
          setState(current.current);
        }
      });
    },
    updatePage(page: ReaderSpeechPage) {
      pageRef.current = page;
      const active = current.current;
      if (!active) return;
      const transition = pending.current;
      if (transition) {
        if (page.page === transition.from) return;
        if (transition.preparing) { controls.current.close(); return; }
        if (!page.ready) return;
        if (page.page !== transition.from + transition.direction) { controls.current.close(); return; }
        runPages.current++;
        const block = transition.direction === 1 ? page.blocks[0] : page.blocks.at(-1);
        if (block) controls.current.play(block, page.page, transition.playing);
        else {
          const navigate = transition.direction === 1 ? page.next : page.previous;
          // Empty pages also consume the run budget; do not prepare or
          // navigate beyond page ten. There is no sentence to keep highlighted.
          if (!navigate || runPages.current >= MAX_AUTOMATIC_READER_PAGES) { controls.current.close(); return; }
          controls.current.requestTurn(page, transition.direction, transition.playing, transition.automatic);
        }
        return;
      }
      if (page.page !== active.page || (page.ready && !page.blocks.some(b => b.id === active.id && b.text === active.text))) controls.current.close();
    },
    detach() {
      pageRef.current = null;
      if (!pending.current && current.current) controls.current.close();
    },
  });
  useEffect(() => {
    setState(null);
    setWaiting(false);
    setAudioLoading(false);
    return () => {
    generation.current++;
    cancelUtterance(!!current.current?.playing && !pending.current && !gap.current);
    clearGap();
    current.current = null;
    pending.current = null;
    runPages.current = 0;
    limitReached.current = false;
    };
  }, [language]);

  return { ...controls.current, state, waiting, audioLoading };
}
export type ReaderPlayback = ReturnType<typeof useReaderPlayback>;

/** The controller retains its selected sentence when paused. Render that
 * sentence (and paired translation) until close/end or a resource/page change;
 * never paint a stale block during a pending page turn. Scroll/audio remain
 * independently gated by state.playing. */
export function readerSpeechHighlightRange(state: ReaderPlayback['state'], waiting: boolean, page: number, blockId: string | undefined): {start:number;end:number}|undefined {
  if(waiting||!state||state.page!==page||state.blockId!==blockId||blockId===undefined||state.start===undefined||state.end===undefined)return undefined;
  return {start:state.start,end:state.end};
}
