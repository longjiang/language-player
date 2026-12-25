import { makeMobileSnippet } from '@/lib/saved-source-navigation';
import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import type { RecallStimulus } from '@langplayer/textbooks';
import { TokenizedText } from '@/components/TokenizedText';
import { useLanguage } from '@/contexts/LanguageContext';
import { useSettingsContext } from '@/contexts/SettingsContext';
import { useInstructionTranslation } from '@/hooks/use-instruction-translation';
import { useT } from '@/hooks/use-t';
import { loadPersistedTask, useTextbookTask } from './task-provider';

/**
 * Shows what the student wrote in an earlier task (SPEC-095).
 *
 * D ➐ asks them to record themselves reading the draft from ➏, so the draft is shown here
 * in the same shape they wrote it: a card per note, each with its `【…】` heading and its
 * note. Headings are tokenized and read-only — the student wrote them in ➏, and this is the
 * page where they read the whole thing back, not edit it. A card whose heading was left
 * blank shows `【_______】`, matching the blank it was written under.
 *
 * The state is the same saved state the source task's store loads, including its content
 * version: a saved answer against an older version is discarded there (ADR-0044), so it must
 * not be shown here either — that mismatch is what made ➐ show notes ➏ no longer had.
 */
export function RecallCard({ stimulus }: { stimulus: RecallStimulus }) {
  const t = useT();
  const ctx = useTextbookTask()!;
  const { l1Lang, l2Lang } = useLanguage();
  const { getL2 } = useSettingsContext();
  const [values, setValues] = useState<Record<string, string> | null>(null);

  const showTranslation = getL2(l2Lang.code).display.translation;
  const titleTranslation = useInstructionTranslation(
    stimulus.title ?? '',
    l1Lang.code,
    l2Lang.code,
    showTranslation,
  );

  useEffect(() => {
    let cancelled = false;
    loadPersistedTask(stimulus.taskId, ctx.book.contentVersion, ctx.book).then((state) => {
      if (!cancelled) setValues(state?.responses ?? {});
    });
    return () => {
      cancelled = true;
    };
  }, [stimulus.taskId, ctx.book]);

  return (
    <View className="gap-3">
      {stimulus.title ? (
        <View className="gap-1">
          <TokenizedText ctx={{source:makeMobileSnippet('textbook')}} text={stimulus.title} l2Code={l2Lang.code} />
          {titleTranslation ? (
            <Text className="text-sm text-muted-foreground">{titleTranslation}</Text>
          ) : null}
        </View>
      ) : null}

      {values === null ? (
        <Text className="text-sm text-muted-foreground">{t('msg.loading')}</Text>
      ) : (
        stimulus.items.map((item) => {
          // A student-written heading comes back from the source task's responses; a
          // printed one (D ➎'s) is content. An empty heading keeps the blank it had.
          const heading =
            (item.headingBlankId ? values[item.headingBlankId] : item.title) ?? '';
          const note = (values[item.blankId] ?? '').trim();
          return (
            <View
              key={item.blankId}
              className="gap-1.5 rounded-lg border border-border p-3"
            >
              <View className="flex-row items-baseline">
                <Text className="text-base font-semibold text-primary">【</Text>
                <TokenizedText ctx={{source:makeMobileSnippet('textbook')}}
                  text={heading || '_______'}
                  l2Code={l2Lang.code}
                  inline
                  inlineFontSize={16}
                  bold
                  textColor="text-primary"
                />
                <Text className="text-base font-semibold text-primary">】</Text>
              </View>
              {note ? (
                <Text className="text-base leading-relaxed text-foreground">{note}</Text>
              ) : (
                <Text className="text-muted-foreground">{t('label.none')}</Text>
              )}
            </View>
          );
        })
      )}
    </View>
  );
}
