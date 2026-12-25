import { Fragment, useMemo, useState } from 'react';
import { clipPopupDefinitionRuns, popupDefinitionRuns, type PopupDefinitionRun } from '@langplayer/utils';
import { Text, View, useWindowDimensions, type TextLayoutEventData, type NativeSyntheticEvent } from 'react-native';

interface Props {
  definitions: readonly string[];
  partOfSpeech?: string;
  moreLabel: string;
  lessLabel: string;
}

type Search = { low: number; high: number; best: number };
type Fit = { mode: 'full' } | { mode: 'probe'; search: Search } | { mode: 'done'; preview: number | null };

const textClass = 'text-foreground';
// Match web's leading-relaxed (14 × 1.625), including in the invisible ruler.
const definitionLineStyle = { fontSize: 14, lineHeight: 23 };
const partOfSpeechClass = 'italic text-muted-foreground';
const actionClass = 'font-medium text-highlight-foreground';
const partOfSpeechStyle = { fontSize: 12, lineHeight: 23 };
const singleLabel = (label: string) => label.replaceAll(' ', '\u00a0');

export function DictionaryInlineDefinitions({ definitions, partOfSpeech, moreLabel, lessLabel }: Props) {
  const runs = useMemo(() => popupDefinitionRuns(definitions), [definitions]);
  const text = runs.map(run => run.text).join('');
  const [width, setWidth] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const { fontScale } = useWindowDimensions();

  if (!text && !partOfSpeech) return null;
  return (
    <View onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}>
      <FitInlineDefinitions
        key={JSON.stringify([text, partOfSpeech, moreLabel, width, fontScale])}
        text={text} runs={runs} partOfSpeech={partOfSpeech} moreLabel={moreLabel} lessLabel={lessLabel}
        width={width} expanded={expanded} onToggle={() => setExpanded(value => !value)}
      />
    </View>
  );
}

function FitInlineDefinitions({ text, runs, partOfSpeech, moreLabel, lessLabel, width, expanded, onToggle }: {
  text: string;
  runs: PopupDefinitionRun[];
  partOfSpeech?: string;
  moreLabel: string;
  lessLabel: string;
  width: number;
  expanded: boolean;
  onToggle: () => void;
}) {
  const [fit, setFit] = useState<Fit>({ mode: 'full' });
  const characters = Array.from(text);
  const probeIndex = fit.mode === 'probe' ? Math.floor((fit.search.low + fit.search.high) / 2) : 0;
  const probeLength = characters.slice(0, probeIndex).join('').trimEnd().length;
  const draw = (runsToDraw: PopupDefinitionRun[]) => runsToDraw.map((run, i) => run.number
    ? <Text className="font-bold" style={definitionLineStyle} key={i}>{run.text}</Text>
    : <Fragment key={i}>{run.text}</Fragment>);

  const measure = ({ nativeEvent }: NativeSyntheticEvent<TextLayoutEventData>) => {
    const lines = nativeEvent.lines;
    if (fit.mode === 'full') {
      if (!text || lines.length <= 3) {
        setFit(previous => previous === fit ? { mode: 'done', preview: null } : previous);
      } else {
        // The first three full-text lines are an upper bound for the prefix
        // once the localized action and ellipsis also occupy the third line.
        const firstThree = Array.from(lines.slice(0, 3).map(line => line.text ?? '').join('')).length;
        setFit(previous => previous === fit ? { mode: 'probe', search: { low: 0, high: Math.min(characters.length - 1, firstThree || characters.length - 1), best: 0 } } : previous);
      }
    } else if (fit.mode === 'probe') {
      const fits = lines.length <= 3;
      const next = {
        low: fits ? probeIndex + 1 : fit.search.low,
        high: fits ? fit.search.high : probeIndex - 1,
        best: fits ? probeLength : fit.search.best,
      };
      // A native onTextLayout can be delivered twice or after the next
      // probe has rendered. Do not let an older measurement advance it.
      setFit(previous => previous === fit
        ? (next.low <= next.high ? { mode: 'probe', search: next } : { mode: 'done', preview: next.best })
        : previous);
    }
  };

  const preview = fit.mode === 'done' ? fit.preview : null;
  const collapsed = !expanded && preview !== null;
  const prefix = partOfSpeech && <Text className={partOfSpeechClass} style={partOfSpeechStyle}>{partOfSpeech}{text ? '\u00a0' : ''}</Text>;
  return (
    <>
      <Text className={textClass} style={definitionLineStyle} numberOfLines={!expanded ? 3 : undefined}>
        {prefix}{draw(collapsed ? clipPopupDefinitionRuns(runs, preview) : runs)}{collapsed && '…'}
        {preview !== null && (
          <Text accessibilityRole="button" accessibilityLabel={expanded ? lessLabel : moreLabel} accessibilityState={{ expanded }}
            className={actionClass} style={definitionLineStyle} onPress={event=>{event.stopPropagation();onToggle();}}>
            {'  '}{singleLabel(expanded ? lessLabel : moreLabel)}
          </Text>
        )}
      </Text>
      {width > 0 && fit.mode !== 'done' && (
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
          style={{ position: 'absolute', width, opacity: 0 }}>
          <Text key={`${fit.mode}:${probeIndex}`} className={textClass} style={definitionLineStyle} onTextLayout={measure}>
            {prefix}{draw(fit.mode === 'probe' ? clipPopupDefinitionRuns(runs, probeLength) : runs)}{fit.mode === 'probe' && '…'}
            {fit.mode === 'probe' && <Text className={actionClass} style={definitionLineStyle}>{'  '}{singleLabel(moreLabel)}</Text>}
          </Text>
        </View>
      )}
    </>
  );
}
