import { makeMobileSnippet } from '@/lib/saved-source-navigation';
import React, { useMemo } from 'react';
import { Text, View } from 'react-native';
import { emphasisRanges, type PatternNotesStimulus } from '@langplayer/textbooks';
import { TokenizedText } from '@/components/TokenizedText';
import { useLanguage } from '@/contexts/LanguageContext';
import { useSettingsContext } from '@/contexts/SettingsContext';
import { useTextListTranslation } from '@/hooks/use-text-list-translation';
import { DialoguePassage } from './DialoguePassage';

/**
 * The workbook's *Focus on Form* usage notes (C ➎).
 *
 * Three patterns, each printed as a one-line explanation and the example exchanges it comes
 * from. The two halves are treated differently, and that is the whole point of the component:
 *
 *  - **The explanation is instructional prose.** It is L2, its key phrase is set in bold, and
 *    its L1 machine translation sits under it — the same rule the task instructions follow
 *    (SPEC-095 § Instructions). No L1 is authored, so it cannot drift from the L2 line.
 *  - **The examples are never translated.** They *are* the language being taught: a
 *    translation under 那就下班车吧 hands over the pattern the student is meant to infer, the
 *    same reason the dictation tasks print a recording instead of its transcript.
 *
 * The bold spans arrive as `**…**` in the content and are converted to `FormatRange`s against
 * the stripped text, which `TokenizedText` applies per token — so the emphasized words stay
 * tappable instead of becoming styled fragments that re-tokenize on their own. The ranges are
 * memoised because this platform's `memo` comparator compares `formats` by reference, and a
 * fresh array per render would re-render the whole token tree.
 *
 * The explanations go through one translation request for the whole page, not one per note.
 */
export function PatternNotes({ stimulus }: { stimulus: PatternNotesStimulus }) {
  const { l1Lang, l2Lang } = useLanguage();
  const { getL2 } = useSettingsContext();
  const showTranslation = getL2(l2Lang.code).display.translation;

  const notes = useMemo(() => stimulus.items.map((item) => emphasisRanges(item.text)), [stimulus]);

  const translations = useTextListTranslation(
    notes.map((note) => note.text),
    l1Lang.code,
    l2Lang.code,
    showTranslation,
  );

  return (
    <View className="gap-6">
      {stimulus.items.map((item, index) => {
        const note = notes[index]!;
        const translation = translations?.[index];
        return (
          <View key={index} className="gap-2">
            <View>
              <TokenizedText ctx={{source:makeMobileSnippet('textbook')}} text={note.text} formats={note.formats} l2Code={l2Lang.code} />
            </View>
            {translation ? (
              <Text className="text-sm text-muted-foreground">{translation}</Text>
            ) : null}
            {/* The examples: speaker-labelled, tokenized, and deliberately not translated. */}
            <View className="border-l-2 border-primary/40 pl-3">
              <DialoguePassage dialogue={{ kind: 'dialogue', lines: item.examples }} />
            </View>
          </View>
        );
      })}
    </View>
  );
}
