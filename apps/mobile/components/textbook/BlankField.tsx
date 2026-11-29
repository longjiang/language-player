import React, { useCallback, useSyncExternalStore } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { bankInDialog, indexToCircled, type BlankSpec } from '@langplayer/textbooks';
import { glyphEms } from '@langplayer/utils';
import { useTextbookTask } from './task-provider';
import { useT } from '@/hooks/use-t';
import { ICON_MUTED, ICON_PRIMARY, PLACEHOLDER_COLOR } from '@/lib/theme-colors';
import { ChevronDown } from 'lucide-react-native';
import { InlineImageSlot } from './InlineImageSlot';
import { CarriedSlot } from './CarriedSlot';
import { SelfCheck } from './SelfCheck';
import { PictureBlankCell } from './PictureBlankCell';
import { useBlankChoice } from './BlankChoice';
import { useBlankDraft } from './use-blank-draft';

/** The workbook identifies questions by circled numeral; blanks share that index. */
function blankLabel(blank: BlankSpec): string {
  const n = Number(blank.id.replace(/^b/, ''));
  return Number.isFinite(n) ? indexToCircled(n) : blank.id;
}

/**
 * One interactive blank, rendered inline in the tokenized passage.
 *
 * A sibling of the token views, never inside one, so the words on either side
 * stay tappable for the dictionary. All state comes from per-blank
 * subscriptions rather than props, so typing here cannot re-render the token
 * tree — which on this platform is the difference between a responsive task and
 * a frozen one.
 */
/** The field's own type scale (`text-base`), one em of it per full-width glyph. */
const FIELD_FONT_SIZE = 16;

/**
 * A typed blank's input.
 *
 * Its own component so the local draft can drive the width — it grows with what has been
 * typed — while the store is written only when the student pauses or leaves the field
 * (`useBlankDraft`). Wide enough for what is typed, measured the same way on both platforms:
 * a CJK glyph is a full em and everything else about half (`glyphEms`). This was `chars * 14`,
 * which under-sized a 16px glyph — and RN sizes a text field to its content, so on a platform
 * where it did not, the answer's last character would be hidden exactly as it was on web.
 */
function TypeBlankInput({
  blank,
  label,
  chars,
  verdictStyle,
}: {
  blank: BlankSpec;
  label: string;
  chars: number;
  verdictStyle: { borderBottomColor: string } | null;
}) {
  const field = useBlankDraft(blank.id);
  const typed = Math.max(chars, glyphEms(field.value)) * FIELD_FONT_SIZE;

  return (
    <TextInput
      value={field.value}
      onChangeText={field.onChange}
      onBlur={field.onBlur}
      accessibilityLabel={label}
      placeholderTextColor={PLACEHOLDER_COLOR}
      autoCapitalize="none"
      autoCorrect={false}
      style={[
        { minWidth: typed + 16, borderBottomWidth: 2, borderBottomColor: ICON_PRIMARY },
        verdictStyle ?? {},
      ]}
      className="px-1 text-center text-base text-foreground"
    />
  );
}

export function BlankField({
  blank,
  variant = 'slot',
  slotLayout = 'inline',
}: {
  blank: BlankSpec;
  /**
   * How a blank answered from a `pictureSet` is printed: `slot` is the illustration box
   * a passage prints (B ➎/➏), `cell` the small tappable blank a map pin, numbered row
   * or table cell prints (A ➊/➋/➌, C ➊/➋). Both open the same picture-choice dialog.
   */
  variant?: 'slot' | 'cell';
  /**
   * How a `slot` is sized: `inline` is the box inside running text, `gutter` fills the
   * column a passage puts beside itself on a wide screen (B ➎ — SPEC-095). `cell`
   * ignores it.
   */
  slotLayout?: 'inline' | 'gutter';
}) {
  const ctx = useTextbookTask();
  const t = useT();
  // A bank the content offers in the dialog (B ➌'s seat classes) is answered *at the blank*: the
  // tap opens the options rather than arming a pool beside the task. Declared with the other
  // hooks, since a hook cannot be called after an early return.
  const inDialog = Boolean(blank.bank && bankInDialog(ctx!.task, blank.bank));
  const choice = useBlankChoice();

  const getValue = useCallback(() => ctx!.store.getValue(blank.id), [ctx, blank.id]);
  const value = useSyncExternalStore(ctx!.store.subscribe, getValue, getValue);

  const getResult = useCallback(() => ctx!.store.getResult(), [ctx]);
  const result = useSyncExternalStore(ctx!.store.subscribe, getResult, getResult);

  const getSelected = useCallback(() => ctx!.selection.get() === blank.id, [ctx, blank.id]);
  const isSelected = useSyncExternalStore(ctx!.selection.subscribe, getSelected, getSelected);

  const blankResult = result?.blanks.find((b) => b.blankId === blank.id);
  const reveal = result && blankResult && !blankResult.correct ? blank.answer : null;
  const label = blankLabel(blank);

  // ── Answered inside a mock app, never by a blank widget ──
  if (blank.kind === 'goal') return null;

  // ── Another task's pick, shown read-only (B ➏ carries B ➎'s pictures) ──
  if (blank.kind === 'carried') {
    return <CarriedSlot blank={blank} layout={slotLayout} />;
  }

  // ── Self-check: no input at all, just a reveal (C ➌) ──
  if (blank.kind === 'selfCheck') {
    return <SelfCheck blank={blank} />;
  }

  // ── Worked example: pre-filled by the workbook, not scored ──
  // A given blank that names an `optionSet` is the exception: it prints as an
  // illustration slot, so its worked-example picture is shown (and re-pickable)
  // by the picture-set branch below rather than as a letter here.
  //
  // A given blank whose bank is offered in the dialog is still **tappable**: the student may want
  // to see the options the worked answer was chosen from (B ➏'s ① A). It stays read-only — the
  // store refuses to write a given blank, and the dialog it opens is read-only too, with that
  // option marked eliminated — so the tap reveals the choices without offering a change.
  if (blank.kind === 'given' && !blank.optionSet) {
    const chipClass =
      'mx-0.5 mb-0.5 flex-row items-center gap-1 rounded border border-dashed border-border bg-muted/40 px-1.5';
    if (inDialog) {
      return (
        <Pressable
          onPress={() => choice?.open(blank.id)}
          accessibilityRole="button"
          accessibilityLabel={`${label} ${blank.answer}`}
          className={chipClass}
        >
          <Text className="text-base text-foreground">{blank.answer}</Text>
          {/* The same caret a blank with choices carries: it is the one sign that the worked
              example opens anything. */}
          <ChevronDown size={12} color={ICON_MUTED} />
        </Pressable>
      );
    }
    return (
      <View className={chipClass}>
        <Text className="text-base text-foreground">{blank.answer}</Text>
      </View>
    );
  }

  const verdictStyle = blankResult
    ? blankResult.correct
      ? { borderBottomColor: '#16a34a' }
      : { borderBottomColor: '#dc2626' }
    : null;


  // ── Typed entry ──
  if (blank.kind === 'type') {
    // Boxed width comes from expectedLength, which defaults to the answer
    // length; it is set explicitly only for dictation, where the workbook
    // prints one box per expected character.
    const chars = Math.max(2, blank.expectedLength ?? blank.answer.length);
    return (
      <View className="mx-0.5 mb-0.5 flex-row items-center">
        <TypeBlankInput blank={blank} label={label} chars={chars} verdictStyle={verdictStyle} />
        {reveal && (
          <Text className="ml-1.5 text-sm font-medium text-green-600">
            {t('review.spell_correct_answer', { answer: reveal })}
          </Text>
        )}
      </View>
    );
  }

  // A blank answering from a picture set is filled by tapping it and choosing a
  // picture, never by typing a letter. What the *shape* of that blank is depends on what
  // the workbook printed: a box for an illustration inside a passage, or a small `( )` /
  // `___` the answer's letter goes into.
  if (blank.optionSet) {
    return variant === 'cell' ? (
      <PictureBlankCell blank={blank} value={value} result={blankResult} />
    ) : (
      <InlineImageSlot blank={blank} value={value} layout={slotLayout} />
    );
  }

  // ── Choose from a bank ──
  // Tapping a bank blank always SELECTS it (unless the content offers the bank in the dialog,
  // handled below). It never clears and never deselects: a filled blank is re-answered by picking
  // another option, and a blank a stray second tap had deselected would silently swallow the next
  // option tap. Re-tapping the same blank is a no-op rather than a toggle.
  const handleChoose = () => {
    if (inDialog) {
      choice?.open(blank.id);
      return;
    }
    ctx!.selection.set(blank.id);
  };

  return (
    <View className="mx-0.5 mb-0.5 flex-row items-center">
      <Pressable
        onPress={handleChoose}
        accessibilityRole="button"
        // A dialog blank's name says what tapping it does; a pool blank's is the question number,
        // which is how the workbook and the key refer to it.
        accessibilityLabel={inDialog ? `${label} ${value || t('msg.please_select_option')}` : label}
        // `min-h-[24px]` is not decoration: the pressable holds an empty `Text` until it is
        // answered, and an empty text box has no height — so the whole tap target was the border
        // under it. 24px matches the picture-cell blank, so every kind of blank is tappable over
        // the same area. `min-w` gives the caret somewhere to sit at the blank's right edge: an
        // empty dialog blank aligns it there instead of centring it, so it reads as an affordance
        // at the end of the line rather than as part of the blank's content.
        className={`min-h-[24px] min-w-[44px] flex-row items-center gap-1 rounded px-1.5 py-0.5 ${
          !value && inDialog ? 'justify-end' : 'justify-center'
        } ${
          blankResult
            ? blankResult.correct
              ? 'bg-green-500/20'
              : 'bg-destructive/20'
            : isSelected
              ? 'bg-primary/20'
              : 'bg-muted/40'
        }`}
        style={[{ borderBottomWidth: 2, borderBottomColor: ICON_PRIMARY }, verdictStyle ?? {}]}
      >
        {/* Empty is empty, and `min-w` is what keeps it visible: the blank's own bottom
            border is the line to write on, so a placeholder underscore inside it drew a second
            line over the first. */}
        <Text className="flex-1 min-w-[28px] text-center text-base text-foreground">{value}</Text>
        {/* A blank whose choices live in a dialog looks like an empty underline, and the pool
            that used to advertise them is gone — so an empty one carries a caret, and an
            answered one does not (its text is the affordance). */}
        {!value && inDialog ? <ChevronDown size={12} color={ICON_MUTED} /> : null}
      </Pressable>
      {reveal && (
        <Text className="ml-1.5 text-sm font-medium text-green-600">
          {t('review.spell_correct_answer', { answer: reveal })}
        </Text>
      )}
    </View>
  );
}

/**
 * Read-only blank for the plain inline render path.
 *
 * That path renders the whole block as sibling `<Text>` children inside one
 * ancestor `<Text>`, where a `TextInput` or `Pressable` cannot live (the same
 * constraint that makes note badges degrade there). It is only reached for
 * `inline` tokenized text — AI-explanation spans — never for a textbook passage,
 * which is block-level and takes the flex path. The value is still live so the
 * display cannot go stale if one is ever used inline.
 */
export function InlineBlankText({ blank }: { blank: BlankSpec }) {
  const ctx = useTextbookTask();
  const getValue = useCallback(() => ctx!.store.getValue(blank.id), [ctx, blank.id]);
  const value = useSyncExternalStore(ctx!.store.subscribe, getValue, getValue);
  return (
    <Text className="text-primary">
      {blank.kind === 'given' ? blank.answer : value || '＿'}
    </Text>
  );
}
