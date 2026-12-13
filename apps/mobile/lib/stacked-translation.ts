import { baseCode } from '@langplayer/utils';
import { isNativeRubyParagraphActive } from '@/components/RubyText';
import { computeRubyLayout } from '@/lib/ruby-layout';

/** Scale the source line, including the space TokenizedText reserves for readings. */
export function stackedTranslationHeight(
  l2Code: string, originalSize: number, factor: number, leading: number, phoneticsShow: string | false,
): number {
  if (phoneticsShow !== 'ruby') return Math.round(originalSize * factor * leading);
  const layout = computeRubyLayout(baseCode(l2Code), {
    fontSize: originalSize,
    lineHeight: Math.round(originalSize * leading),
    showPhonetics: true,
    phoneticsShow,
  });
  const pitch = isNativeRubyParagraphActive()
    ? layout.linePitch
    : layout.baseLeading + layout.readingSize - layout.rubyPull;
  return Math.round(pitch * factor);
}
