'use client';

import { useSyncExternalStore } from 'react';
import { reportRanges, type SignupRange } from '@/types/analytics';

const KEY = 'admin.reporting.range';
const CHANGE = 'admin-reporting-range-change';
const DEFAULT_RANGE: SignupRange = 'last_7_days';
let fallback: SignupRange = DEFAULT_RANGE;

function readRange(): SignupRange {
  try {
    const stored = window.localStorage.getItem(KEY);
    return reportRanges().some(option => option.value === stored) ? stored as SignupRange : DEFAULT_RANGE;
  } catch {
    return fallback;
  }
}

function subscribe(listener: () => void) {
  window.addEventListener(CHANGE, listener);
  window.addEventListener('storage', listener);
  return () => {
    window.removeEventListener(CHANGE, listener);
    window.removeEventListener('storage', listener);
  };
}

function setRange(value: SignupRange) {
  fallback = value;
  try { window.localStorage.setItem(KEY, value); } catch { /* restricted storage: session fallback */ }
  window.dispatchEvent(new Event(CHANGE));
}

/** Shared by the two reporting pages; SSR always starts with the safe default. */
export function useReportRange() {
  return [useSyncExternalStore(subscribe, readRange, () => DEFAULT_RANGE), setRange] as const;
}
