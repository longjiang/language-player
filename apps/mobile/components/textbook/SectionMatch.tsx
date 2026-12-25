import { makeMobileSnippet } from '@/lib/saved-source-navigation';
import React, { useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { ChevronDown } from 'lucide-react-native';
import {
  emphasisRanges,
  indexToCircled,
  stripEmphasis,
  type SectionMatchStimulus,
} from '@langplayer/textbooks';
import { TokenizedText } from '@/components/TokenizedText';
import { useLanguage } from '@/contexts/LanguageContext';
import { useSettingsContext } from '@/contexts/SettingsContext';
import { useT } from '@/hooks/use-t';
import { useTextListTranslation } from '@/hooks/use-text-list-translation';
import { ICON_MUTED } from '@/lib/theme-colors';
import { useTextbookTask } from './task-provider';
import { DialoguePassage } from './DialoguePassage';

/**
 * The workbook's dialogue-analysis task (C ➏).
 *
 * The exercise is **tagging**, not filling: the six parts of a ticket purchase print first as
 * the reference, then the ➍ dialogue appears cut into six consecutive runs, each headed by a
 * picker that names the part that run belongs to. A word bank at the foot of the page would be
 * a screen away from the run being tagged and would not say which run an answer belongs to,
 * which is the shape SPEC-095 gives banks and the shape this task must not have.
 *
 * A run's tag is a `choose` blank whose answer is a part's circled numeral, and the six
 * dropdowns are the whole response — Check answers grades them.
 *
 * The picker is a sheet rather than a segmented row: six options with a four-word label each do
 * not fit a phone's width, and the options are what the student is reading. That is the
 * platform's mapping of SPEC-095's `<select>`, which web renders natively.
 *
 * The parts, their printed branch lines and the 想一想 box are instructional prose, so they are
 * tokenized L2 with machine translations underneath (one request for the page); the dialogue
 * runs are the text under analysis and are not translated, as a transcript's lines are not.
 */
export function SectionMatch({ stimulus }: { stimulus: SectionMatchStimulus }) {
  const { l1Lang, l2Lang } = useLanguage();
  const { getL2 } = useSettingsContext();
  const t = useT();
  const showTranslation = getL2(l2Lang.code).display.translation;

  const parts = useMemo(
    () =>
      stimulus.parts.map((part) => ({
        text: emphasisRanges(part.text),
        lines: (part.lines ?? []).map((line) => emphasisRanges(line)),
      })),
    [stimulus],
  );
  const thinking = useMemo(
    () => (stimulus.thinking ? emphasisRanges(stimulus.thinking) : null),
    [stimulus],
  );

  /**
   * The prose that has an L1 line, flattened into the one list the request takes.
   *
   * `slots` records where each piece landed, so translation `n` is applied to the string that
   * produced it rather than by re-deriving indexes at render time — the parts carry a variable
   * number of branch lines.
   */
  const { inputs, slots, thinkingSlot } = useMemo(() => {
    const list: string[] = [];
    const partSlots = stimulus.parts.map((part) => {
      const text = list.push(part.text) - 1;
      const lines = (part.lines ?? []).map((line) => list.push(line) - 1);
      return { text, lines };
    });
    const thinkingIndex = stimulus.thinking ? list.push(stimulus.thinking) - 1 : -1;
    return { inputs: list, slots: partSlots, thinkingSlot: thinkingIndex };
  }, [stimulus]);

  const translations = useTextListTranslation(inputs, l1Lang.code, l2Lang.code, showTranslation);

  const options = useMemo(
    () =>
      stimulus.parts.map((part, index) => {
        const numeral = indexToCircled(index + 1);
        return { value: numeral, label: `${numeral} ${stripEmphasis(part.text)}` };
      }),
    [stimulus],
  );

  return (
    <View className="gap-6">
      {/* The parts, in the workbook's order: what the runs are tagged with. */}
      <View className="gap-3">
        {stimulus.parts.map((part, index) => {
          const rendered = parts[index]!;
          const translation = translations?.[slots[index]!.text];
          return (
            <View key={index} className="gap-1">
              <View className="flex-row items-start gap-2">
                <Text className="mt-0.5 w-5 text-sm font-semibold text-primary">
                  {indexToCircled(index + 1)}
                </Text>
                <View className="min-w-0 flex-1">
                  <TokenizedText ctx={{source:makeMobileSnippet('textbook')}}
                    text={rendered.text.text}
                    formats={rendered.text.formats}
                    l2Code={l2Lang.code}
                  />
                </View>
              </View>
              {translation ? (
                <Text className="pl-7 text-sm text-muted-foreground">{translation}</Text>
              ) : null}
              {rendered.lines.map((line, lineIndex) => {
                const lineTranslation = translations?.[slots[index]!.lines[lineIndex]!];
                return (
                  <View key={lineIndex} className="pl-7">
                    <TokenizedText ctx={{source:makeMobileSnippet('textbook')}} text={line.text} formats={line.formats} l2Code={l2Lang.code} />
                    {lineTranslation ? (
                      <Text className="text-sm text-muted-foreground">{lineTranslation}</Text>
                    ) : null}
                  </View>
                );
              })}
            </View>
          );
        })}
      </View>

      {/* The dialogue, cut into the runs the student tags. */}
      <View className="gap-4">
        {stimulus.sections.map((section, index) => (
          <View key={section.blankId} className="gap-2 rounded-md border border-border p-3">
            <SectionPicker
              blankId={section.blankId}
              options={options}
              // Six identical controls need to be told apart, and the run itself has no
              // printed number.
              ariaLabel={`${t('msg.section_match_pick')} ${index + 1}/${stimulus.sections.length}`}
            />
            <DialoguePassage dialogue={{ kind: 'dialogue', lines: section.lines }} />
          </View>
        ))}
      </View>

      {/* The workbook's 想一想 callout: a question to think about, with no space to answer it. */}
      {thinking ? (
        <View className="gap-1 rounded-md border border-primary/40 bg-primary/5 p-3">
          <TokenizedText ctx={{source:makeMobileSnippet('textbook')}} text={thinking.text} formats={thinking.formats} l2Code={l2Lang.code} />
          {translations?.[thinkingSlot] ? (
            <Text className="text-sm text-muted-foreground">{translations[thinkingSlot]}</Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/**
 * One run's tag.
 *
 * Its own component so each picker subscribes to its own blank: the parent never holds the six
 * answers, so picking in one cannot re-render the other five or the dialogue they head.
 */
function SectionPicker({
  blankId,
  options,
  ariaLabel,
}: {
  blankId: string;
  options: { value: string; label: string }[];
  ariaLabel: string;
}) {
  const ctx = useTextbookTask()!;
  const t = useT();
  const [open, setOpen] = useState(false);

  const getValue = useCallback(() => ctx.store.getValue(blankId), [ctx, blankId]);
  const value = useSyncExternalStore(ctx.store.subscribe, getValue, getValue);

  const getResult = useCallback(() => ctx.store.getResult(), [ctx]);
  const result = useSyncExternalStore(ctx.store.subscribe, getResult, getResult);
  const blankResult = result?.blanks.find((entry) => entry.blankId === blankId);
  const answer = ctx.task.blanks?.[blankId]?.answer ?? '';
  const selected = options.find((option) => option.value === value);

  return (
    <View className="gap-1">
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={ariaLabel}
        accessibilityHint={selected ? selected.label : t('msg.please_select_option')}
        className={`flex-row items-center justify-between gap-2 rounded-md border px-2 py-2 active:bg-muted ${
          blankResult
            ? blankResult.correct
              ? 'border-green-600'
              : 'border-destructive'
            : 'border-border'
        }`}
      >
        <Text
          className={`min-w-0 flex-1 text-sm ${
            selected ? 'text-foreground' : 'text-muted-foreground'
          }`}
          numberOfLines={1}
        >
          {selected ? selected.label : t('msg.please_select_option')}
        </Text>
        <ChevronDown size={16} color={ICON_MUTED} />
      </Pressable>
      {blankResult && !blankResult.correct ? (
        <Text className="text-sm font-medium text-green-600">
          {t('review.spell_correct_answer', { answer })}
        </Text>
      ) : null}

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable className="flex-1 justify-end bg-black/50" onPress={() => setOpen(false)}>
          <View className="max-h-[70%] gap-2 rounded-t-2xl bg-popover p-4">
            <Text className="text-base font-semibold text-foreground">{ariaLabel}</Text>
            <ScrollView>
              {options.map((option) => (
                <Pressable
                  key={option.value}
                  onPress={() => {
                    ctx.store.setValue(blankId, option.value);
                    setOpen(false);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: value === option.value }}
                  className={`rounded-md px-2 py-2.5 active:bg-muted ${
                    value === option.value ? 'bg-primary/10' : ''
                  }`}
                >
                  <Text className="text-sm text-foreground">{option.label}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}
