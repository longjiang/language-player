'use client';

import { useSyncExternalStore } from 'react';
import { reportRanges, type SignupRange } from '@/types/analytics';

export interface ReportBounds { from: string; to: string }
const KEY = 'admin.reporting.range';
const CHANGE = 'admin-reporting-range-change';
const DEFAULT_RANGE: SignupRange = 'last_7_days';
let fallback: string = DEFAULT_RANGE;

export function validReportBounds(bounds: ReportBounds): boolean {
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  const days = (Date.parse(bounds.to) - Date.parse(bounds.from)) / 86400000;
  return iso.test(bounds.from) && iso.test(bounds.to) && days >= 0 && days <= 3660;
}
function decode(value: string): { range: SignupRange; bounds: ReportBounds | null } {
  const [kind, from, to] = value.split('|');
  if (kind === 'custom' && from && to && validReportBounds({ from, to })) {
    return { range: 'custom', bounds: { from, to } };
  }
  return { range: reportRanges().some(option => option.value === value) ? value as SignupRange : DEFAULT_RANGE, bounds: null };
}
function readRange(): string {
  try { return window.localStorage.getItem(KEY) || DEFAULT_RANGE; }
  catch { return fallback; }
}
function subscribe(listener: () => void) {
  window.addEventListener(CHANGE, listener);
  window.addEventListener('storage', listener);
  return () => {
    window.removeEventListener(CHANGE, listener);
    window.removeEventListener('storage', listener);
  };
}
function save(value: string) {
  fallback = value;
  try { window.localStorage.setItem(KEY, value); } catch { /* restricted storage: session fallback */ }
  window.dispatchEvent(new Event(CHANGE));
}
function setRange(value: SignupRange) {
  if (value !== 'custom') save(value);
}
function setCustomRange(bounds: ReportBounds) {
  if (validReportBounds(bounds)) save(`custom|${bounds.from}|${bounds.to}`);
}
export function useReportRange() {
  const saved = useSyncExternalStore(subscribe, readRange, () => DEFAULT_RANGE);
  const { range, bounds } = decode(saved);
  return [range, setRange, bounds, setCustomRange] as const;
}
