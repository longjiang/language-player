'use client';

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

/** Keep subtitle index/scroll geometry in cheap shells, without mounting
 * token, speech, menu, dictionary and per-row observer trees off screen.
 * One IntersectionObserver tracks the actual viewport; only its delta changes
 * React state. The active line can hydrate before auto-scroll reaches it. */
export function useTranscriptWindow(
  listRef: RefObject<HTMLDivElement | null>,
  scrollRef: RefObject<HTMLDivElement | null> | undefined,
  count: number,
  identity: string | undefined,
  enabled: boolean,
) {
  const [near, setNear] = useState<Set<number> | null>(null);
  const [unsupported, setUnsupported] = useState(false);
  const heights = useRef(new Map<number, number>());
  const currentIdentity = useRef(identity);
  if (currentIdentity.current !== identity) {
    currentIdentity.current = identity;
    heights.current = new Map();
  }

  useEffect(() => {
    if (!enabled || !listRef.current) return;
    // Modern browsers (including iOS Safari) support IntersectionObserver.
    // If unavailable, preserve full interactive functionality.
    if (typeof IntersectionObserver === 'undefined') {
      setUnsupported(true);
      return;
    }
    const list = listRef.current;
    let root: HTMLElement | null = scrollRef?.current ?? list.parentElement;
    while (root && (!/^(auto|scroll)$/.test(getComputedStyle(root).overflowY) ||
      root.scrollHeight <= root.clientHeight || root.clientHeight > window.innerHeight * 1.5)) root = root.parentElement;
    const rootEl = root && root.contains(list) ? root : null;
    let received = false;
    let cancelled = false;
    const observer = new IntersectionObserver(entries => {
      if (cancelled) return;
      const initial = !received;
      received = true;
      setNear(old => {
        const next = !initial && old ? new Set(old) : new Set<number>();
        for (const entry of entries) {
          const i = Number((entry.target as HTMLElement).dataset.subtitleIndex);
          if (!Number.isInteger(i)) continue;
          if (entry.isIntersecting) next.add(i);
          else next.delete(i);
        }
        if (old && next.size === old.size && [...next].every(i => old.has(i))) return old;
        return next;
      });
    }, { root: rootEl, rootMargin: '400px 0px', threshold: 0 });
    const rows = list.querySelectorAll<HTMLElement>('[data-subtitle-index]');
    for (const row of rows) observer.observe(row);
    return () => { cancelled = true; observer.disconnect(); };
  }, [enabled, count, identity, listRef, scrollRef]);

  // Explicitly limit initial heavy work even before the browser reports its
  // first intersection. All shells are present, including distant seek targets.
  const interactive = (index: number, activeIndex: number) =>
    !enabled || unsupported || index === activeIndex ||
    (near === null ? index < 12 : near.has(index));
  const rememberHeight = useCallback((index: number, height: number) => {
    if (height > 0) heights.current.set(index, height);
  }, []);
  return { interactive, rememberHeight, previousHeight: (index: number) => heights.current.get(index) };
}
