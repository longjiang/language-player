import React from 'react';
import { Text, TextInput, View } from 'react-native';
import { useBlankDraft } from './use-blank-draft';
import { TokenizedText } from '@/components/TokenizedText';
import { useLanguage } from '@/contexts/LanguageContext';
import { useT } from '@/hooks/use-t';
import { glyphEms } from '@langplayer/utils';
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

/** A fixed card heading (D ➎'s five printed topics). */
function FixedCardHeading({ title }: { title: string }) {
  const { l2Lang } = useLanguage();
  return (
    <View className="flex-row items-baseline">
      <Text className="text-base font-semibold text-primary">【</Text>
      {/* The tokenizer owns the size; the colour and weight are what make it a heading. */}
      <TokenizedText
        text={title}
        l2Code={l2Lang.code}
        inline
        inlineFontSize={16}
        bold
        textColor="text-primary"
      />
      <Text className="text-base font-semibold text-primary">】</Text>
    </View>
  );
}

/**
 * A card heading the student writes (D ➏), so they choose their own structure.
 *
 * The field is a `free` blank like the note below it, so the heading persists, syncs and is
 * read back by ➐'s recall. `_______` is the placeholder; the brackets are the workbook's
 * category marks, kept around whatever the student calls the section.
 */
function EditableCardHeading({ blankId }: { blankId: string }) {
  const t = useT();
  const field = useBlankDraft(blankId);
  // The field is only as wide as its text, so the blank and the `_______` line are the same
  // width; it starts at the placeholder's width and grows with the heading. `glyphEms` is the
  // app's CJK-aware estimate (a Han glyph is one em, everything else about half).
  const width = (Math.max(glyphEms('_______'), glyphEms(field.value)) + 0.5) * 16;

  return (
    <View className="flex-row items-baseline">
      <Text className="text-base font-semibold text-primary">【</Text>
      <TextInput
        value={field.value}
        onChangeText={field.onChange}
        onBlur={field.onBlur}
        accessibilityLabel={t('label.note_heading')}
        placeholder="_______"
        placeholderTextColor={PLACEHOLDER_COLOR}
        style={{ width }}
        className="mx-1 border-0 px-0 text-base font-semibold text-primary"
      />
      <Text className="text-base font-semibold text-primary">】</Text>
    </View>
  );
}

/**
 * Note-taking into titled cards.
 *
 * D ➎/➏: the student writes notes under five topics. A card's heading is either printed
 * (D ➎: primary, bold, tokenized `【…】`) or written by the student (D ➏: an editable
 * `【_______】` heading, so they decide how to structure the talk). D ➎'s 路线 card also
 * starts from the workbook's first two lines (`BlankSpec.prefill`).
 */
export function NoteCards({
  cards,
}: {
  cards: Array<{ blankId: string; title?: string; headingBlankId?: string }>;
}) {
  return (
    <View className="gap-3">
      {cards.map((card) => (
        <View key={card.blankId} className="gap-1.5 rounded-lg border border-border p-3">
          {card.headingBlankId ? (
            <EditableCardHeading blankId={card.headingBlankId} />
          ) : card.title ? (
            <FixedCardHeading title={card.title} />
          ) : null}
          <FreeWrite blankId={card.blankId} rows={4} />
        </View>
      ))}
    </View>
  );
}
