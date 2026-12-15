import { expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'dark' }) }));
vi.mock('@/components/RubyText', () => ({
  isNativeRubyActive: () => false,
  isNativeRubyParagraphActive: () => false,
}));

import { computeRubyLayout } from './ruby-layout';

it('does not reserve a reading band for a phonetics-suppressed language', () => {
  const layout = computeRubyLayout('es', {
    fontSize: 16,
    lineHeight: 22,
    showPhonetics: true,
    phoneticsShow: 'ruby',
  });
  expect(layout.isRubyMode).toBe(false);
  expect(layout.linePitch).toBe(22);
});

it('still reserves a reading band for an eligible language', () => {
  const layout = computeRubyLayout('ja', {
    fontSize: 16,
    lineHeight: 22,
    showPhonetics: true,
    phoneticsShow: 'ruby',
  });
  expect(layout.isRubyMode).toBe(true);
  expect(layout.linePitch).toBe(22 + layout.readingBand);
});
