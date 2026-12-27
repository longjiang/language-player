import { type PdfOverlayOffsets } from '@langplayer/shared';
import { useCallback, useRef, useState } from 'react';
import type { ReaderPagePreview } from '@langplayer/shared';
import { Pressable } from '@/components/ui/pressable';
import { Animated, View, Text, TextInput, ActivityIndicator, Platform, useWindowDimensions } from 'react-native';
import { AlignLeft, Check, ChevronLeft, ChevronRight, File, ImageIcon, List } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, buttonTextClass } from '@/components/ui/button';
import { useReaderOverlayForeground } from '@/hooks/use-reader-overlay';
import { useResponsive } from '@/hooks/use-responsive';
import { ICON_MUTED } from '@/lib/theme-colors';
import { useT } from '@/hooks/use-t';
import { ZoomableImage, type PdfTouchSelection } from './ZoomableImage';
import type { PdfViewPoint, PdfViewRect } from '@/lib/pdf-page-hit';
import type { RenderSharpPdfPage } from '@/hooks/use-pdf-zoom-raster';
import { KeyboardHeightSpacer } from '@/components/ui/keyboard-height-spacer';

export function ViewSwitch({ original, pdf, toggle, chromeInset, chromeShift, overlayShown, overlayOpacity }: {
  original: boolean; pdf?: boolean; toggle: () => void; chromeInset: number; chromeShift: Animated.AnimatedInterpolation<number>; overlayShown: boolean; overlayOpacity: Animated.Value;
}) {
  const t = useT();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const overlayForeground = useReaderOverlayForeground();
  const label = t(original ? 'action.show_text' : pdf ? 'action.show_page' : 'action.show_image');
  const Icon = original ? AlignLeft : pdf ? File : ImageIcon;
  return (
    <Animated.View className="absolute z-40" pointerEvents={overlayShown ? 'auto' : 'none'} style={{ opacity: overlayOpacity, top: insets.top + 10.5, left: chromeInset, transform: [{ translateY: chromeShift }], maxWidth: Math.max(0, width - chromeInset * 2 - 96) }}>
      <Button variant="outline" size="sm" className={original ? 'border-input/30 bg-background/30 active:bg-accent/30' : undefined} onPress={toggle} accessibilityRole="button" accessibilityLabel={label}>
        <Icon size={14} color={original ? overlayForeground : ICON_MUTED} />
        <Text numberOfLines={2} className={buttonTextClass('outline') + ' shrink leading-tight'}>{label}</Text>
      </Button>
    </Animated.View>
  );
}

interface OriginalProps {
  onRasterLoad?: (failed: boolean) => void;
  src: string | null;
  renderSharpPage?: RenderSharpPdfPage;
  alt: string;
  page: number;
  total: number;
  select: (page: number) => void;
  chrome: boolean;
  overlayShown: boolean;
  overlayOpacity: Animated.Value;
  failed?: boolean;
  carousel?: React.ReactNode;
  contents?: () => void;
  toggleChrome: () => void;
  onPageTap?: (point: PdfViewPoint | null) => void;
  wordHighlight?: PdfViewRect;
  savedWordMarks?: readonly PdfViewRect[];
  pdfOverlayOffsets?: PdfOverlayOffsets;
  savedGlosses?: readonly import('@/lib/pdf-page-hit').PdfQuickGlossLabel[];
  rangeHighlights?: readonly PdfViewRect[];
  rangeHandles?: readonly [PdfViewPoint, PdfViewPoint];
  onRangeSelection?: PdfTouchSelection;
  selectionMenu?: React.ReactNode;
  pagePreview?: ReaderPagePreview;
}

export function OriginalView({
  onRasterLoad, src, renderSharpPage, alt, page, total, select, chrome, overlayShown, overlayOpacity, failed, carousel, contents,
  toggleChrome, onPageTap, wordHighlight, savedWordMarks, savedGlosses, pdfOverlayOffsets, rangeHighlights, rangeHandles, onRangeSelection, selectionMenu, pagePreview,
}: OriginalProps) {
  const t = useT();
  const go = useCallback((next: number) => {
    if (Number.isInteger(next) && next >= 1 && next <= total && next !== page) select(next);
  }, [page, select, total]);
  const [bottomBarHeight, setBottomBarHeight] = useState(0);
  const [pageFieldFocused, setPageFieldFocused] = useState(false);
  const swipe = useCallback((step: number) => go(page + step), [go, page]);
  const insets = useSafeAreaInsets();
  const { isMd } = useResponsive();
  const action = (label: string, Icon: typeof AlignLeft, press: () => void, arrow = false, disabled = false) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={press}
      className="flex-row items-center gap-1 rounded p-1 active:bg-muted" style={{ opacity: disabled ? 0.3 : 1 }}>
      <Icon size={18} color={ICON_MUTED} />
      {isMd && !arrow && <Text className="text-xs text-muted-foreground">{label}</Text>}
    </Pressable>
  );
  return (
    <View className="relative flex-1">
      <View className="min-h-0 flex-1">
        {failed ? <Pressable className="flex-1 items-center justify-center" onPress={toggleChrome} accessibilityLabel={t('action.show_toolbars')}>
          <Text className="text-destructive">{t('error.something_went_wrong')}</Text>
        </Pressable>
          : src ? <ZoomableImage onRasterLoad={onRasterLoad} key={pagePreview ? page : src} uri={src} renderSharpPage={renderSharpPage} accessibilityLabel={alt} onSwipe={swipe} onTap={onPageTap ?? toggleChrome} wordHighlight={wordHighlight} savedWordMarks={savedWordMarks} savedGlosses={savedGlosses} pdfOverlayOffsets={pdfOverlayOffsets} pagePreview={pagePreview}
              rangeHighlights={rangeHighlights} rangeHandles={rangeHandles} onRangeSelection={onRangeSelection}
              selectionMenu={selectionMenu} selectionTopInset={insets.top}
              counterShown={overlayShown || chrome} counterOpacity={overlayOpacity} counter={`${page} / ${total}`}
              counterBottomInset={Math.max(insets.bottom, chrome ? bottomBarHeight : 0)} />
            : <Pressable className="flex-1 items-center justify-center" onPress={toggleChrome} accessibilityLabel={t('action.show_toolbars')}>
              <ActivityIndicator color={ICON_MUTED} />
            </Pressable>}
      </View>
      {chrome ? (
        <View className="absolute inset-x-0 bottom-0 z-20 bg-background/95" style={{ paddingBottom: insets.bottom }}
          onLayout={({ nativeEvent }) => setBottomBarHeight(nativeEvent.layout.height)}>
          {!pageFieldFocused && carousel}
          <View className="flex-row items-center justify-center gap-2 border-t border-border pt-2">
            {action(t('action.previous'), ChevronLeft, () => go(page - 1), true, page <= 1)}
            <View className="flex-row items-center">
              <PageField key={page} page={page} go={go} focused={pageFieldFocused} setFocused={setPageFieldFocused} />
              <Text className="text-xs text-muted-foreground"> / {total}</Text>
            </View>
            {action(t('action.next'), ChevronRight, () => go(page + 1), true, page >= total)}
            {contents && action(t('action.contents'), List, contents)}
          </View>
          <KeyboardHeightSpacer enabled={pageFieldFocused} />
        </View>
      ) : null}
    </View>
  );
}

function PageField({ page, go, focused, setFocused }: {
  page: number; go: (page: number) => void; focused: boolean; setFocused: (focused: boolean) => void;
}) {
  const field = useRef<TextInput>(null);
  const [value, setValue] = useState(String(page));
  const t = useT();
  return (
    <>
      <TextInput
        ref={field}
        testID="reader-original-page-input"
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        // iPad number-pad floats over the jump row without a docked keyboard inset.
        keyboardType={Platform.OS === 'ios' && Platform.isPad ? 'numbers-and-punctuation' : 'number-pad'}
        returnKeyType="done"
        selectTextOnFocus
        className="w-10 p-0 text-right text-xs text-muted-foreground"
        accessibilityLabel={t('action.go_to_page')}
        value={value}
        onChangeText={(next) => setValue(next.replace(/[^0-9]/g, ''))}
        onEndEditing={({ nativeEvent }) => {
          setValue(String(page));
          go(Number(nativeEvent.text));
        }}
      />
      {focused ? (
        <Pressable accessibilityRole="button" accessibilityLabel={t('action.go_to_page')}
          testID="reader-original-page-apply" className="ml-1 rounded p-2 active:bg-muted"
          onPress={() => field.current?.blur()}>
          <Check size={16} color={ICON_MUTED} />
        </Pressable>
      ) : null}
    </>
  );
}
