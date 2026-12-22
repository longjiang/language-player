import React, { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { Text, View, type NativeSyntheticEvent, type TextLayoutEventData } from 'react-native';
import { popupContextExcerpt, popupContextFocus, popupNativeContextLines, popupContextShrinkOverflow, type PopupContextRange } from '@langplayer/utils';
import { Pressable } from '@/components/ui/pressable';
import { useGlyphLang } from '@/hooks/use-glyph-lang';
import { useSettingsContext } from '@/contexts/SettingsContext';
import { useT } from '@/hooks/use-t';
import { typeFaceFontFamily } from '@/lib/ruby-layout';
import { ZOOM_TO_REM } from '@/lib/text-scale';

export function PopupContextPreview({ source, surface, target, translation, l2Code, wrapSource, translationControl, children }: {
  source: string;
  surface: string;
  target?: PopupContextRange | null;
  translation?: string;
  l2Code: string;
  wrapSource: (content: ReactNode) => ReactNode;
  translationControl?: ReactNode;
  children: (excerpt: string, start: number, collapsed: boolean, onRenderedLineCount?: (count: number) => void) => ReactNode;
}) {
  const t = useT();
  const { tokenizedText } = useSettingsContext();
  const lang = useGlyphLang(l2Code);
  const [expanded, setExpanded] = useState(false);
  const [width, setWidth] = useState(0);
  const [trimmed, setTrimmed] = useState<{ key: string; range: PopupContextRange }>();
  const [lines, setLines] = useState<PopupContextRange[]>();
  const [translationLayout, setTranslationLayout] = useState<{ text: string; overflows: boolean }>();
  const sourceFocus = useMemo(() => popupContextFocus(source, surface, target), [source, surface, target]);

  const onSourceLayout = useCallback((event: NativeSyntheticEvent<TextLayoutEventData>) => {
    const next = popupNativeContextLines(source, event.nativeEvent.lines.map(line => line.text));
    setLines(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
  }, [source]);
  const onTranslationLayout = useCallback((event: NativeSyntheticEvent<TextLayoutEventData>) => {
    if (translation === undefined) return;
    const overflows = event.nativeEvent.lines.length > 2;
    setTranslationLayout(previous => previous?.text === translation && previous.overflows === overflows
      ? previous : { text: translation, overflows });
  }, [translation]);

  const initialRange = useMemo(() => lines && popupContextExcerpt(source, lines, sourceFocus), [source, lines, sourceFocus]);
  const trimKey = JSON.stringify([source, initialRange, sourceFocus, lang, tokenizedText.zoom, tokenizedText.typeFace, tokenizedText.leading, width]);
  const activeKey = useRef(trimKey);
  activeKey.current = trimKey;
  const range = trimmed?.key === trimKey ? trimmed.range : initialRange;
  const clipped = !!range && (range.start > 0 || range.end < source.length);
  const translationOverflow = translation !== undefined && translationLayout?.text === translation && translationLayout.overflows;
  const collapsed = clipped && !expanded;
  const start = collapsed ? range.start : 0;
  const excerpt = collapsed ? source.slice(start, range.end) : source;
  const decorated = (collapsed && start > 0 ? '…' : '') + excerpt + (collapsed && range.end < source.length ? '…' : '');
  const shrinkOnOverflow = useCallback((count: number) => {
    if (count <= 2 || !collapsed || !range || activeKey.current !== trimKey) return;
    const nextRange = popupContextShrinkOverflow(source, range, sourceFocus);
    if (nextRange.start === range.start && nextRange.end === range.end) return;
    setTrimmed(previous => {
      // Ignore duplicate/late measurements from the old preview.
      if (previous?.key === trimKey && (previous.range.start !== range.start || previous.range.end !== range.end)) return previous;
      return { key: trimKey, range: nextRange };
    });
  }, [source, range, trimKey, sourceFocus, collapsed]);
  const fontSize = 16 * (ZOOM_TO_REM[tokenizedText.zoom] ?? 1);
  const fontFamily = typeFaceFontFamily(tokenizedText.typeFace, lang) ?? undefined;
  const lineHeight = Math.round(fontSize * (tokenizedText.leading ?? 1.625));

  return <>
    {wrapSource(
      <View className="relative" onLayout={event => setWidth(event.nativeEvent.layout.width)}>
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
          className="absolute inset-x-0 top-0 opacity-0">
          <Text lang={lang} style={{ fontSize, fontFamily, lineHeight }} textBreakStrategy="simple" onTextLayout={onSourceLayout}>{source}</Text>
        </View>
        {/* Measure the actual decorated string first; original two lines may no
            longer fit once the ellipses are inserted. The real tokenized
            paragraph also reports its layout because its shaping can differ. */}
        {collapsed && <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
          className="absolute inset-x-0 top-0 opacity-0">
          <Text key={decorated} lang={lang} style={{ fontSize, fontFamily, lineHeight }} textBreakStrategy="simple"
            onTextLayout={event => shrinkOnOverflow(event.nativeEvent.lines.length)}>{decorated}</Text>
        </View>}
        {children(decorated, start - (collapsed && start > 0 ? 1 : 0), collapsed, collapsed ? shrinkOnOverflow : undefined)}
      </View>,
    )}
    {translation !== undefined && (!clipped || expanded) && (
      <View className="relative mt-2">
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
          className="absolute inset-x-0 top-0 opacity-0">
          <Text className="text-sm leading-relaxed" onTextLayout={onTranslationLayout}>{translation}</Text>
        </View>
        <Text className="text-sm leading-relaxed text-muted-foreground" numberOfLines={expanded ? undefined : 2}>{translation}</Text>
      </View>
    )}
    {(clipped || translationOverflow || translationControl) && (
      <View className="flex-row items-center justify-between gap-2 pt-3">
        <View>
          {(clipped || translationOverflow) && (
            <Pressable accessibilityRole="button" accessibilityState={{ expanded }}
              className="min-h-9 justify-center" onPress={() => setExpanded(value => !value)}>
              <Text className="text-sm font-medium text-highlight-foreground">{t(expanded ? 'action.show_less' : 'action.show_more')}</Text>
            </Pressable>
          )}
        </View>
        {translationControl}
      </View>
    )}
  </>;
}
