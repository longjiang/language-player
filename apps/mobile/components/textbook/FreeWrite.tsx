import React from 'react';
import { Text, TextInput, View } from 'react-native';
import { useBlankDraft } from './use-blank-draft';
import { TokenizedText } from '@/components/TokenizedText';
import { useLanguage } from '@/contexts/LanguageContext';
import { PLACEHOLDER_COLOR } from '@/lib/theme-colors';

/**
 * An open writing surface.
 *
 * Backed by a `free` blank, which is recorded but never scored — there is no
 * correct answer to a free-writing prompt, and grading one would be worse than
 * not asking. The text still persists with the rest of the attempt.
 */
export function FreeWrite({ blankId, rows = 6 }: { blankId: string; rows?: number }) {
  const field = useBlankDraft(blankId);

  // RN has no `rows`; approximate a text area from the line height.
  const height = rows * 24 + 20;

  return (
    <TextInput
      value={field.value}
      onChangeText={field.onChange}
      onBlur={field.onBlur}
      multiline
      textAlignVertical="top"
      placeholderTextColor={PLACEHOLDER_COLOR}
      style={{ height }}
      className="w-full rounded-lg border border-border bg-card p-3 text-base text-foreground"
    />
  );
}

/**
 * Note-taking into titled cards.
 *
 * D ➎/➏: the student writes notes under five topics. Each title is a heading — in the
 * primary colour, bold, bracketed `【…】` the way the workbook sets a category — and
 * tokenized like any other L2 text, so a word in it can be looked up. D ➎'s 路线 card starts
 * from the workbook's first two lines (`BlankSpec.prefill`); the rest are blank inputs.
 */
export function NoteCards({ cards }: { cards: Array<{ blankId: string; title: string }> }) {
  const { l2Lang } = useLanguage();

  return (
    <View className="gap-3">
      {cards.map((card) => (
        <View key={card.blankId} className="gap-1.5 rounded-lg border border-border p-3">
          <View className="flex-row items-baseline">
            <Text className="text-base font-semibold text-primary">【</Text>
            {/* The tokenizer owns the size; the colour and weight are what make it a heading. */}
            <TokenizedText
              text={card.title}
              l2Code={l2Lang.code}
              inline
              inlineFontSize={16}
              bold
              textColor="text-primary"
            />
            <Text className="text-base font-semibold text-primary">】</Text>
          </View>
          <FreeWrite blankId={card.blankId} rows={4} />
        </View>
      ))}
    </View>
  );
}
