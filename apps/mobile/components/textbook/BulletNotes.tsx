import { makeMobileSnippet } from '@/lib/saved-source-navigation';
import React from 'react';
import { Text, View } from 'react-native';
import { MessageCircle } from 'lucide-react-native';
import type { BulletNotesStimulus } from '@langplayer/textbooks';
import { TokenizedText } from '@/components/TokenizedText';
import { useLanguage } from '@/contexts/LanguageContext';
import { useSettingsContext } from '@/contexts/SettingsContext';
import { useInstructionTranslation } from '@/hooks/use-instruction-translation';
import { ICON_PRIMARY } from '@/lib/theme-colors';

/**
 * A category heading over bulleted statements (D ➌).
 *
 * The recording's notes are printed as categories — "直接回答对方问题的话：" and "提起其它信息
 * 或注意点的话：" — each statement behind a speech bubble. The heading is tokenized L2 in the
 * primary colour, and its L1 machine translation sits underneath it when the display setting
 * asks for translations, the same rule the task instructions follow. The statements are
 * ordinary passage text, so their inline blanks and look-ups work exactly as they do there.
 */
export function BulletNotes({ stimulus }: { stimulus: BulletNotesStimulus }) {
  const { l1Lang, l2Lang } = useLanguage();
  const { getL2 } = useSettingsContext();
  const showTranslation = getL2(l2Lang.code).display.translation;
  const headingTranslation = useInstructionTranslation(
    stimulus.heading,
    l1Lang.code,
    l2Lang.code,
    showTranslation,
  );

  return (
    <View className="gap-3">
      <View className="gap-1">
        {/* `bold` + `text-primary` is the heading treatment: the tokenizer owns the type
            size, so the colour and weight are what set it apart from the statements. */}
        <TokenizedText ctx={{source:makeMobileSnippet('textbook')}}
          text={stimulus.heading}
          l2Code={l2Lang.code}
          bold
          textColor="text-primary"
        />
        {headingTranslation ? (
          <Text className="text-sm text-muted-foreground">{headingTranslation}</Text>
        ) : null}
      </View>

      <View className="gap-3">
        {stimulus.items.map((text, i) => (
          <View key={i} className="flex-row items-start gap-2">
            {/* The bullet is the recording's speech: a bubble, in the same primary colour as
                the heading, so the statements read as things that were said. */}
            <View className="mt-1.5">
              <MessageCircle size={16} color={ICON_PRIMARY} />
            </View>
            <View className="flex-1">
              <TokenizedText ctx={{source:makeMobileSnippet('textbook')}} text={text} l2Code={l2Lang.code} leading={2} />
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}
