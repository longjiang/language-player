import { useState } from 'react';
import { Text, View, useWindowDimensions, type TextLayoutEventData, type NativeSyntheticEvent } from 'react-native';

interface Props {
  definitions: readonly string[];
  moreLabel: string;
  lessLabel: string;
}

type Search = { low: number; high: number; best: string };
type Fit = { mode: 'full' } | { mode: 'probe'; search: Search } | { mode: 'done'; preview: string | null };

const textClass = 'text-sm leading-relaxed text-foreground';
const actionClass = 'font-medium text-highlight-foreground';
const singleLabel = (label: string) => label.replaceAll(' ', '\u00a0');

export function DictionaryInlineDefinitions({ definitions, moreLabel, lessLabel }: Props) {
  const text = definitions.map((definition, i) => definitions.length > 1 ? `${i + 1}. ${definition}` : definition).join(' · ');
  const [width, setWidth] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const { fontScale } = useWindowDimensions();

  if (!text) return null;
  return (
    <View onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}>
      <FitInlineDefinitions
        key={JSON.stringify([text, moreLabel, width, fontScale])}
        text={text} moreLabel={moreLabel} lessLabel={lessLabel}
        width={width} expanded={expanded} onToggle={() => setExpanded(value => !value)}
      />
    </View>
  );
}

function FitInlineDefinitions({ text, moreLabel, lessLabel, width, expanded, onToggle }: {
  text: string;
  moreLabel: string;
  lessLabel: string;
  width: number;
  expanded: boolean;
  onToggle: () => void;
}) {
  const [fit, setFit] = useState<Fit>({ mode: 'full' });
  const characters = Array.from(text);
  const probeIndex = fit.mode === 'probe' ? Math.floor((fit.search.low + fit.search.high) / 2) : 0;
  const probe = fit.mode === 'probe' ? characters.slice(0, probeIndex).join('').replace(/[\s·]+$/u, '') + '…' : text;

  const measure = ({ nativeEvent }: NativeSyntheticEvent<TextLayoutEventData>) => {
    const lines = nativeEvent.lines;
    if (fit.mode === 'full') {
      if (lines.length <= 3) {
        setFit({ mode: 'done', preview: null });
      } else {
        // The first three full-text lines are an upper bound for the prefix
        // once the localized action and ellipsis also occupy the third line.
        const firstThree = Array.from(lines.slice(0, 3).map(line => line.text ?? '').join('')).length;
        setFit({ mode: 'probe', search: { low: 0, high: Math.min(characters.length - 1, firstThree || characters.length - 1), best: '' } });
      }
    } else if (fit.mode === 'probe') {
      const fits = lines.length <= 3;
      const next = {
        low: fits ? probeIndex + 1 : fit.search.low,
        high: fits ? fit.search.high : probeIndex - 1,
        best: fits ? probe : fit.search.best,
      };
      setFit(next.low <= next.high ? { mode: 'probe', search: next } : { mode: 'done', preview: next.best });
    }
  };

  const preview = fit.mode === 'done' ? fit.preview : null;
  return (
    <>
      <Text className={textClass} numberOfLines={!expanded && preview === null ? 3 : undefined}>
        {expanded || preview === null ? text : preview}
        {preview !== null && (
          <Text accessibilityRole="button" accessibilityLabel={expanded ? lessLabel : moreLabel} accessibilityState={{ expanded }}
            className={actionClass} onPress={onToggle}>
            {'  '}{singleLabel(expanded ? lessLabel : moreLabel)}
          </Text>
        )}
      </Text>
      {width > 0 && fit.mode !== 'done' && (
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
          style={{ position: 'absolute', width, opacity: 0 }}>
          <Text key={`${fit.mode}:${probeIndex}`} className={textClass} onTextLayout={measure}>
            {probe}
            {fit.mode === 'probe' && <Text className={actionClass}>{'  '}{singleLabel(moreLabel)}</Text>}
          </Text>
        </View>
      )}
    </>
  );
}
