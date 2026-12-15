import { describe, expect, it } from 'vitest';
import { createSettingsV2 } from '@langplayer/shared';
import {
  isNewerSettings,
  parseSettingsStorageValue,
} from './settings-storage';

function settings(ts: string, theme: 'light' | 'dark' = 'dark') {
  const value = createSettingsV2();
  value.ts = ts;
  value.display = { ...value.display, theme };
  return value;
}

describe('cross-tab settings (SPEC-143)', () => {
  it('parses and normalizes a complete v2 blob', () => {
    const blob = settings('2026-12-15T12:00:00.000Z', 'light');
    const parsed = parseSettingsStorageValue(JSON.stringify(blob));
    expect(parsed).not.toBeNull();
    expect(parsed!.v).toBe(2);
    expect(parsed!.ts).toBe(blob.ts);
    expect(parsed!.display.theme).toBe('light');
  });

  it('ignores missing, malformed, and non-v2 values', () => {
    expect(parseSettingsStorageValue(null)).toBeNull();
    expect(parseSettingsStorageValue('not json')).toBeNull();
    expect(parseSettingsStorageValue('null')).toBeNull();
    expect(parseSettingsStorageValue(JSON.stringify({ v: 1, ts: 'x' }))).toBeNull();
  });

  it('accepts only a strictly newer timestamp', () => {
    const older = settings('2026-12-15T12:00:00.000Z');
    const newer = settings('2026-12-15T12:00:01.000Z');
    expect(isNewerSettings(newer, older)).toBe(true);
    expect(isNewerSettings(older, newer)).toBe(false);
    expect(isNewerSettings(older, older)).toBe(false);
  });
});
