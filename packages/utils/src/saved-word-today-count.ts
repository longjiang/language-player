'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export interface LocalDayWindow {
  start: number;
  end: number;
}

/** The learner's device-local calendar day, including 23/25-hour DST days. */
export function localDayWindow(now = new Date()): LocalDayWindow {
  const y = now.getFullYear(), m = now.getMonth(), d = now.getDate();
  return { start: new Date(y, m, d).getTime(), end: new Date(y, m, d + 1).getTime() };
}

interface SavedDateEvidence {
  id: string;
  date?: number;
  savedAt?: string;
  instances?: readonly { timestamp: number }[];
}

/** Recover the earliest existing first-save evidence without altering the roster.
 * The server's first_saved_at merge uses the minimum of valid dates and occurrence
 * timestamps; never use an updatedAt, review time, or synthetic "now" fallback. */
export function firstSavedDate(word: SavedDateEvidence): number | null {
  let first: number | null = null;
  const consider = (value: unknown) => {
    if (typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 8.64e15) {
      first = first === null ? value : Math.min(first, value);
    }
  };
  consider(word.date);
  if (typeof word.savedAt === 'string') consider(Date.parse(word.savedAt));
  for (const instance of word.instances ?? []) consider(instance.timestamp);
  return first;
}

export function countSavedWordsToday(words: readonly SavedDateEvidence[], day: LocalDayWindow): number {
  // The hydrated roster is normally unique. Defensive duplicate handling must
  // not count a later copy of a word whose original save is earlier.
  const dates = new Map<string, number>();
  for (const word of words) {
    const first = firstSavedDate(word);
    if (!word.id || first === null) continue;
    const prior = dates.get(word.id);
    dates.set(word.id, prior === undefined ? first : Math.min(prior, first));
  }
  let count = 0;
  for (const date of dates.values()) if (date >= day.start && date < day.end) count++;
  return count;
}

type SubscribeResume = (refresh: () => void) => () => void;

/** Shared clock for account-menu counts. No polling or server fetch. Recheck
 * local date/timezone at midnight, platform foreground/focus, or menu open. */
export function useLocalDayWindow(subscribeResume?: SubscribeResume) {
  const [day, setDay] = useState(() => localDayWindow());
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const refresh = useCallback(function refreshDay() {
    clearTimeout(timer.current);
    const next = localDayWindow();
    setDay(previous => previous.start === next.start && previous.end === next.end ? previous : next);
    timer.current = setTimeout(refreshDay, Math.max(250, next.end - Date.now() + 25));
  }, []);
  useEffect(() => {
    refresh();
    const unsubscribe = subscribeResume?.(refresh);
    return () => { clearTimeout(timer.current); unsubscribe?.(); };
  }, [refresh, subscribeResume]);
  return { day, refresh };
}
