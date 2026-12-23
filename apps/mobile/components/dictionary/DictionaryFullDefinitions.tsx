import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

interface Props {
  definitions: readonly string[];
  partOfSpeech?: string | null;
  collapsible?: boolean;
  moreLabel: string;
  lessLabel: string;
}

const INITIAL_MEANINGS = 5;

/** Detail entries show five complete numbered meanings until expanded. The
 * popup retains its own measured three-line inline layout instead. */
export function DictionaryFullDefinitions({ definitions, partOfSpeech, collapsible = false, moreLabel, lessLabel }: Props) {
  const [expanded, setExpanded] = useState(false);
  if (!definitions.length) return null;
  const canExpand = collapsible && definitions.length > INITIAL_MEANINGS;
  const visible = canExpand && !expanded ? definitions.slice(0, INITIAL_MEANINGS) : definitions;
  return (
    <View className="mt-4 rounded-lg bg-muted/40 p-3">
      {partOfSpeech && <Text className="mb-2 text-xs italic text-muted-foreground">{partOfSpeech}</Text>}
      {visible.map((def, i) => (
        <View key={i} className="flex-row gap-2 mb-1.5">
          {definitions.length > 1 && <Text className="text-sm text-muted-foreground shrink-0">{i + 1}.</Text>}
          <Text className="text-sm text-foreground flex-1">{def}</Text>
        </View>
      ))}
      {canExpand && (
        <Pressable accessibilityRole="button" accessibilityState={{ expanded }}
          className="min-h-11 self-start justify-center px-1"
          onPress={() => setExpanded(value => !value)}>
          <Text className="text-sm font-medium text-highlight-foreground">
            {expanded ? lessLabel : `${moreLabel} (${definitions.length - INITIAL_MEANINGS})`}
          </Text>
        </Pressable>
      )}
    </View>
  );
}
