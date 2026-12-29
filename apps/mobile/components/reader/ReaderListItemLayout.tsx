import type { ReactNode } from 'react';
import { Text, View } from 'react-native';
import type { ContentBlock, TextBlock } from '@/lib/parse-markdown';

const LIST_BULLETS = ['•', '◦', '▪'] as const;

/** Preserve the marker of consecutive flat list items, including nested runs. */
export function readerListItemMarker(block: TextBlock, allBlocks: ContentBlock[]): string {
  const depth = block.listDepth ?? 0;
  if (!block.ordered) return LIST_BULLETS[Math.min(depth, LIST_BULLETS.length - 1)]!;
  const idx = allBlocks.indexOf(block);
  let ordinal = 0;
  for (let i = idx - 1; i >= 0; i--) {
    const previous = allBlocks[i];
    if (previous?.kind !== 'text' || previous.type !== 'list-item'
      || (previous.ordered ?? false) !== (block.ordered ?? false)
      || (previous.listDepth ?? 0) !== depth
      || (previous.start ?? 1) !== (block.start ?? 1)) break;
    ordinal++;
  }
  return `${(block.start ?? 1) + ordinal}.`;
}

interface ReaderListItemLayoutProps {
  marker: string;
  depth: number;
  source: ReactNode;
  translation?: ReactNode;
  sideBySide: boolean;
  split: number;
  gap: number;
  sourceDirection: 'ltr' | 'rtl';
  translationDirection: 'ltr' | 'rtl';
  markerFontSize: number;
  markerLineHeight: number;
  splitHandle?: ReactNode;
}

/**
 * The visible and hidden measuring renderers must use the same list geometry.
 * Nesting and marker width belong inside the source column, never in front of
 * the whole bilingual row; keeping the translation column unindented aligns
 * it and its drag handle with neighboring paragraphs.
 */
export function ReaderListItemLayout({
  marker, depth, source, translation, sideBySide, split, gap,
  sourceDirection, translationDirection, markerFontSize, markerLineHeight, splitHandle,
}: ReaderListItemLayoutProps) {
  const columns = (
    <View className="flex-row items-start"
      style={{ paddingStart: 8 + depth * 16, direction: sourceDirection }}>
      <Text className="shrink-0 text-muted-foreground"
        style={{ marginEnd: 8, fontSize: markerFontSize, lineHeight: markerLineHeight }}>{marker}</Text>
      <View className="flex-1 min-w-0">
        {source}
        {!sideBySide && translation && (
          <View style={{ direction: translationDirection }}>{translation}</View>
        )}
      </View>
    </View>
  );

  if (!sideBySide) return columns;
  return (
    <View className="flex-row items-start" style={{ gap, direction: sourceDirection }}>
      <View className="min-w-0" style={{ flex: split }} testID="reader-list-source">{columns}</View>
      {splitHandle}
      <View className="min-w-0" style={{ flex: 1 - split, direction: translationDirection }} testID="reader-list-translation">
        {translation}
      </View>
    </View>
  );
}
