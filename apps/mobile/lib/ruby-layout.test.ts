import { expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'dark' }) }));
vi.mock('@/components/RubyText', () => ({
  isNativeRubyActive: () => false,
  isNativeRubyParagraphActive: () => false,
}));

import { computeRubyLayout, resolveTokenTextAlignment, tokenFlexAlignment } from './ruby-layout';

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

it('defaults RTL tokens to the physical right edge and respects explicitly centered bands',()=>{
  expect(resolveTokenTextAlignment('ar')).toBe('right');
  expect(resolveTokenTextAlignment('ar-SA')).toBe('right');
  expect(resolveTokenTextAlignment('de')).toBe('left');
  expect(resolveTokenTextAlignment('ar','center')).toBe('center');
  expect(tokenFlexAlignment(true,'right')).toBe('flex-start');
  expect(tokenFlexAlignment(true,'left')).toBe('flex-end');
  expect(tokenFlexAlignment(false,'right')).toBe('flex-end');
  expect(tokenFlexAlignment(false,'left')).toBe('flex-start');
});
