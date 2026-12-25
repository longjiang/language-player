import { makeMobileSnippet } from '@/lib/saved-source-navigation';
import React from 'react';
import { Text, View } from 'react-native';
import type { LessonMeta } from '@langplayer/textbooks';
import { useT } from '@/hooks/use-t';
import { useLanguage } from '@/contexts/LanguageContext';
import { useSettingsContext } from '@/contexts/SettingsContext';
import { useInstructionTranslation } from '@/hooks/use-instruction-translation';
import { TokenizedText } from '@/components/TokenizedText';

/**
 * The **Can-Do** section that closes a lesson (SPEC-123), mobile port.
 *
 * It appears on the last task of a lesson only: the line that says the lesson is finished, then
 * the workbook's CAN-DO statement in a card. Both lines are authored L2 content on `LessonMeta`,
 * so the section has nothing to fetch and no unit numeral to compute.
 *
 * Styled as the **Focus on Form** section is (SPEC-121): a section heading, the L2 line tokenized
 * so any word opens the dictionary, and a card for the statement. The intro's translation follows
 * the instruction rule (`display.translation`); the card's is always shown, as a grammar chip's
 * is.
 */
export function CanDoSection({ lesson }: { lesson: LessonMeta }) {
  const t = useT();
  const { l1Lang, l2Lang } = useLanguage();
  const { getL2 } = useSettingsContext();

  const intro = lesson.canDoIntro ?? '';
  const statement = lesson.canDo ?? '';

  const introTranslation = useInstructionTranslation(
    intro,
    l1Lang.code,
    l2Lang.code,
    getL2(l2Lang.code).display.translation,
  );
  // Always on: the learner is being told what they can now do, and the translation is what makes
  // that legible — the same reasoning as a Focus on Form chip's example (SPEC-121).
  const statementTranslation = useInstructionTranslation(statement, l1Lang.code, l2Lang.code, true);

  // A lesson without a statement has nothing to hand back, so the section is absent rather than
  // a heading over an empty card.
  if (!statement) return null;

  return (
    <View className="gap-3 border-t border-border pt-4">
      <Text className="text-2xl font-semibold text-foreground">{t('title.can_do')}</Text>
      {intro !== '' && (
        <View className="gap-1">
          <TokenizedText ctx={{source:makeMobileSnippet('textbook')}} text={intro} l2Code={l2Lang.code} />
          {introTranslation && (
            <Text className="text-xs text-muted-foreground">{introTranslation}</Text>
          )}
        </View>
      )}
      {/* The statement's card, in the grammar card's shape: a bordered surface on the card
          background, so it reads as the lesson's summary rather than another instruction. */}
      <View className="rounded-lg border border-border bg-card p-3">
        <TokenizedText ctx={{source:makeMobileSnippet('textbook')}} text={statement} l2Code={l2Lang.code} />
        {statementTranslation && (
          <Text className="mt-1 text-xs italic text-muted-foreground">{statementTranslation}</Text>
        )}
      </View>
    </View>
  );
}
