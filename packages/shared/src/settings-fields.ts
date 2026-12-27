import { L2_DEFAULTS, normalizeSettingsV2, type SettingsV2 } from './types';

export interface SettingsChange {
  path: string[];
  value: string | number | boolean | null;
  at: number;
  id: string;
}

export interface SettingsAck {
  settings_v2: SettingsV2;
  outcomes: { path: string[]; id: string; status: 'applied' | 'duplicate' | 'conflict' }[];
}

let lastEdit = 0;
export function settingsEditTime() {
  lastEdit = Math.max(lastEdit + 1, Date.now());
  return lastEdit;
}

const safe = (key: string) => !['__proto__', 'constructor', 'prototype', 'offlineMode'].includes(key);
function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? value as Record<string, unknown> : {};
}

/** Diff setter results against their own previous render. An implicitly created
 * language starts with defaults, so its untouched fields never hit the wire. */
export function settingsChanges(next: object, prev?: SettingsV2, at = settingsEditTime(),
  id = at + '-' + Math.random().toString(36).slice(2)): SettingsChange[] {
  const changes: SettingsChange[] = [];
  function visit(value: unknown, before: unknown, path: string[]) {
    if (value === before || value === undefined) return;
    if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      changes.push({ path, value, id, at });
      return;
    }
    for (const [key, child] of Object.entries(record(value))) {
      if (!safe(key) || (!path.length && ['v', 'ts'].includes(key))) continue;
      let old = record(before)[key];
      if (prev && path.length === 1 && path[0] === 'l2') old ??= L2_DEFAULTS;
      // The pair is selected together. Include both codes even if one matches locally.
      visit(child, path[0] === 'languagePair' ? undefined : old, [...path, key]);
    }
  }
  visit(next, prev, []);
  return changes;
}

export function overlaySettings(base: SettingsV2, pending: SettingsChange[]) {
  const copy = JSON.parse(JSON.stringify(base)) as SettingsV2;
  for (const { path, value } of pending) {
    if (!path.length || !path.every(safe)) continue;
    let target = record(copy);
    for (const part of path.slice(0, -1)) {
      const child = record(target[part]);
      target[part] = child;
      target = child;
    }
    target[path[path.length - 1]!] = value;
  }
  return normalizeSettingsV2(copy);
}

export function acknowledgesSettings(result: Partial<SettingsAck> | null, sent: SettingsChange[]): result is SettingsAck {
  return result?.settings_v2?.v === 2 && Number.isFinite(Date.parse(result.settings_v2.ts)) &&
    Array.isArray(result.outcomes) &&
    result.outcomes.length === sent.length && sent.every(({ id, path }, i) => {
      const outcome = result.outcomes?.[i];
      return outcome?.id === id && JSON.stringify(outcome.path) === JSON.stringify(path) &&
        ['applied', 'duplicate', 'conflict'].includes(outcome.status);
    });
}
