import { describe, expect, it } from 'vitest';
import { shortLevelLabel } from './level-badge';

describe('shortLevelLabel (SPEC-146 follow-up)', () => {
  it('uses existing bare CEFR labels without the scale prefix', () => {
    expect(shortLevelLabel(4, 'es')).toBe('B1');
    expect(shortLevelLabel(7, 'fr')).toBe('C2');
  });

  it('uses the HSK 2025 scale only for Chinese', () => {
    expect(shortLevelLabel(3, 'zh')).toBe('HSK 3');
    expect(shortLevelLabel(7, 'zh')).toBe('HSK 7-9');
    expect(shortLevelLabel(3, 'lzh')).toBe('HSK 3');
  });

  it('keeps concise labels for other scales', () => {
    expect(shortLevelLabel(4, 'ja')).toBe('N3');
    expect(shortLevelLabel(6, 'ko')).toBe('5');
    expect(shortLevelLabel(6, 'de')).toBe('C1');
  });
});
