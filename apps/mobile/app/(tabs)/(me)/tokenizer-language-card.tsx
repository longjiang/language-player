import React, { useEffect, useState } from 'react';
import { View, Text, ActivityIndicator } from 'react-native';
import { useLanguage } from '@/contexts/LanguageContext';
import { useSettingsContext } from '@/contexts/SettingsContext';
import { useT } from '@/hooks/use-t';
import { useEpubPagination } from '@/hooks/use-epub-pagination';
import { ICON_MUTED } from '@/lib/theme-colors';
import { PaginatedReader } from '@/components/reader/PaginatedReader';
import { loadSampleContent, nativeLanguageName, flagEmoji } from '@langplayer/shared';
import { bootLogger, logwarn } from '@/lib/logger';
import { useResponsive } from '@/hooks/use-responsive';

const { log: appLog } = bootLogger;

/**
 * One language's tokenization test in the tokenizer test page.
 *
 * The card is mounted lazily by the parent FlatList (windowed), and only then
 * imports the language's sample chunk. Same lazy-load contract as the web
 * tokenizer page.
 */
export function TokenizerLanguageCard({ code, height, longSample, showTranslationOverride }: { code: string; height: number; longSample: boolean; /** Test-page PREVIEW override for the per-L2 translation setting. `undefined`
 *  = follow this language's own `l2[code].display.translation` (the default,
 *  and what every real surface does). The harness sets it so the calibration
 *  view can be flipped across all languages at once without editing each
 *  language's setting; it is deliberately NOT persisted. */
showTranslationOverride?: boolean }) {
  const { l1Lang } = useLanguage();
  const { getL2 } = useSettingsContext();
  // This card renders ONE language (`code`), so it follows that language's
  // per-L2 translation setting — the test screen shows many L2s at once and
  // each must reflect its own value.
  const showTranslation = showTranslationOverride ?? getL2(code).display.translation;
  const { isMd } = useResponsive();
  const t = useT();

  const [sample, setSample] = useState<{ text: string; title: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    appLog(`tokenizer card loading l2=${code} long=${longSample}`);
    loadSampleContent(code)
      .then((c) => {
        if (cancelled) return;
        // Short by default; long sample when the toggle is on (falls back to
        // the short paragraph when the language has no long sample authored).
        const text = longSample ? (c.long ?? c.short) : c.short;
        appLog(`tokenizer card sample loaded l2=${code} long=${longSample} chars=${text.length}`);
        setSample({ text, title: c.title });
      })
      .catch(() => {
        logwarn(`tokenizer card sample load failed l2=${code}`);
      });
    return () => {
      cancelled = true;
    };
  }, [code, longSample]);

  const sampleMarkdown = sample?.text ?? '';
  const samplePagination = useEpubPagination({
    text: sampleMarkdown,
    l1Code: l1Lang.code,
    l2Code: code,
    showTranslation,
    resetKey: `${code}:${longSample ? 'long' : 'short'}:${sample ? 'ready' : 'loading'}`,
  });

  // Clamp the card to the measured content for SHORT text so a short sample
  // doesn't render inside a tall pane with a trailing blank (SPEC-087). The
  // long sample keeps the full card height. Header ≈ 44px; the reader fills
  // the remaining height with one page.
  const clampUsed = !longSample && sample && samplePagination.contentHeight > 0;
  const readerHeight = clampUsed
    ? Math.max(240, Math.min(height, samplePagination.contentHeight + 44))
    : height;

  return (
    <View style={{ height: readerHeight, flex: 1 }} className="overflow-hidden rounded-lg border border-border bg-card p-3">
      <View className="flex-row items-center gap-2 border-b border-border px-4 py-3">
        <Text className="text-base font-semibold text-foreground">
          {flagEmoji(code)} {nativeLanguageName(code)}
        </Text>
      </View>
      <View className="flex-1">
        {sample ? (
          <PaginatedReader
            blocks={samplePagination.blocks}
            visibleBlocks={samplePagination.visibleBlocks}
            visibleStartIdx={samplePagination.visibleStartIdx}
            page={samplePagination.page}
            totalPages={samplePagination.totalPages}
            hasMeasured={samplePagination.hasMeasured}
            loadingTokens={samplePagination.loadingTokens}
            tokenCache={samplePagination.tokenCache}
            blockTranslations={samplePagination.blockTranslations}
            isTranslating={samplePagination.isTranslating}
            prevPage={samplePagination.prevPage}
            nextPage={samplePagination.nextPage}
            goToPage={samplePagination.goToPage}
            handleMeasureBlock={samplePagination.handleMeasureBlock}
            onVisibleBlocksChange={samplePagination.onVisibleBlocksChange}
            contentWidth={samplePagination.contentWidth}
            onViewportLayout={samplePagination.handleViewportLayout}
            measuredWindow={samplePagination.measuredWindow}
            measureStart={samplePagination.measureStart}
            measureEnd={samplePagination.measureEnd}
            measureNonce={samplePagination.measureNonce}
            hasPrev={samplePagination.hasPrev}
            hasNext={samplePagination.hasNext}
            flipping={samplePagination.flipping}
            measuring={samplePagination.measuring}
            l2Code={code}
            l1Code={l1Lang.code}
            showTranslation={showTranslation}
            translationSideBySide={isMd}
            showTextActions
            t={t}
          />
        ) : (
          <View className="flex-1 items-center justify-center">
            <ActivityIndicator size="small" color={ICON_MUTED} />
            <Text className="mt-2 text-sm text-muted-foreground">{t('msg.loading')}</Text>
          </View>
        )}
      </View>
    </View>
  );
}
