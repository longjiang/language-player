import { makeMobileSnippet } from '@/lib/saved-source-navigation';
import React, { useState } from 'react';
import { useRouter } from 'expo-router';
import { Linking, Pressable, Text, View } from 'react-native';
import { BookOpen, Play } from 'lucide-react-native';
import {
  TBLT_HSK4_FOCUS_ON_FORM_INSTRUCTION,
  type FocusOnFormPoint,
} from '@langplayer/textbooks';
import { useT } from '@/hooks/use-t';
import { useLanguage } from '@/contexts/LanguageContext';
import { useSettingsContext } from '@/contexts/SettingsContext';
import { useInstructionTranslation } from '@/hooks/use-instruction-translation';
import { useTextListTranslation } from '@/hooks/use-text-list-translation';
import { useGrammarItem } from '@/hooks/use-grammar-item';
import { TokenizedText } from '@/components/TokenizedText';
import { ICON_MUTED, ICON_PRIMARY } from '@/lib/theme-colors';
import {
  highlightForms,
  matchedBankTarget,
  rowExamples,
  rowLectureUrl,
  rowTitle,
  type GrammarItemRow,
} from '@/lib/grammar';
import { GrammarPointDialog } from './GrammarPointDialog';

/**
 * The **Focus on Form** section at the foot of a task (SPEC-121), mobile port.
 *
 * One chip per grammar point the task declares. The chip shows the pattern, its translation and
 * the first example sentence (the task's own when authored, else the syllabus's), and opens the
 * detail view in a dialog.
 *
 * Renders nothing for the tasks that declare no points — which is most of the unit.
 */
export function FocusOnFormSection({ points }: { points: FocusOnFormPoint[] }) {
  const t = useT();
  const { l1Lang, l2Lang } = useLanguage();
  const { getL2 } = useSettingsContext();
  const router = useRouter();
  const [open, setOpen] = useState<{ row: GrammarItemRow; examples: string[] } | null>(null);

  // Instructional prose follows the instructions' rule: the L2 line is the content, the L1 line
  // under it is support, and the learner's display setting decides whether it is shown.
  const instructionTranslation = useInstructionTranslation(
    TBLT_HSK4_FOCUS_ON_FORM_INSTRUCTION,
    l1Lang.code,
    l2Lang.code,
    getL2(l2Lang.code).display.translation,
  );

  if (points.length === 0) return null;

  return (
    <View className="gap-3 border-t border-border pt-4">
      <View>
        {/* A major section, not a caption: body-size-plus, with air under it. */}
        <Text className="text-2xl font-semibold text-foreground">{t('title.focus_on_form')}</Text>
        <View className="mt-3 gap-1">
          <TokenizedText ctx={{source:makeMobileSnippet('grammar')}} text={TBLT_HSK4_FOCUS_ON_FORM_INSTRUCTION} l2Code={l2Lang.code} />
          {instructionTranslation && (
            <Text className="text-xs text-muted-foreground">{instructionTranslation}</Text>
          )}
        </View>
      </View>
      {points.map((point) => (
        <GrammarChip key={point.grammarPointId} point={point} onOpen={setOpen} />
      ))}
      <GrammarPointDialog
        row={open?.row ?? null}
        extraExamples={open?.examples ?? []}
        matchedBank={((): { label: string; onPress: () => void } | null => {
          // SPEC-119 § Mobile port landed the bank route, so the matched point is a link now
          // rather than the dead text SPEC-121 had to show.
          if (!open?.row) return null;
          const target = matchedBankTarget(open.row);
          if (!target) return null;
          return {
            label: target.label,
            onPress: () => router.push(target.path as never),
          };
        })()}
        onClose={() => setOpen(null)}
      />
    </View>
  );
}

/**
 * One grammar point as a pressable card.
 *
 * The lecture is a **sibling** pressable, not nested inside the card's own: two targets that
 * mean different things (open the detail vs leave for a video) cannot be one button, and nesting
 * them makes the inner one unreachable. With no lecture the icon moves inside the card, so the
 * whole card still opens the dialog.
 *
 * A chip whose row is still loading — or whose id the corpus no longer has — renders nothing.
 */
function GrammarChip({
  point,
  onOpen,
}: {
  point: FocusOnFormPoint;
  onOpen: (value: { row: GrammarItemRow; examples: string[] }) => void;
}) {
  const t = useT();
  const { l1Lang, l2Lang } = useLanguage();
  const row = useGrammarItem(point.grammarPointId);

  const title = row ? rowTitle('2025', row) : '';
  const customExamples = (point.examples ?? []).map((s) => s.trim()).filter(Boolean);
  const example = row ? (customExamples[0] ?? rowExamples('2025', row)[0] ?? '') : '';

  // Title and sentence in one request; a pending or failed translation renders nothing.
  const lines = [title, example].filter(Boolean);
  const translations = useTextListTranslation(lines, l1Lang.code, l2Lang.code, true);
  const titleTranslation = title ? translations?.[0] ?? '' : '';
  const exampleTranslation = title && example ? translations?.[1] ?? '' : '';

  if (!row) return null;

  const lecture = rowLectureUrl('2025', row);
  const highlight = highlightForms('2025', row);

  const content = (
    <View className="gap-1">
      <View className="flex-row items-start gap-2">
        {!lecture && <BookOpen size={14} color={ICON_MUTED} style={{ marginTop: 2 }} />}
        <View className="flex-1">
          <TokenizedText ctx={{source:makeMobileSnippet('grammar')}} text={title} l2Code={l2Lang.code} highlightTerms={highlight} />
        </View>
      </View>
      {titleTranslation !== '' && titleTranslation !== title && (
        <Text className="text-xs text-muted-foreground">{titleTranslation}</Text>
      )}
      {example !== '' && (
        // Bulleted, with air above it, so the example reads as a quotation of the pattern
        // rather than a continuation of its name. The translation stays inside the bullet's
        // column so it lines up under the sentence.
        <View className="mt-3 flex-row items-start gap-1.5">
          <Text className="text-sm text-muted-foreground">•</Text>
          <View className="flex-1">
            <TokenizedText ctx={{source:makeMobileSnippet('grammar')}} text={example} l2Code={l2Lang.code} highlightTerms={highlight} />
            {exampleTranslation !== '' && exampleTranslation !== example && (
              <Text className="mt-0.5 text-xs italic text-muted-foreground">
                {exampleTranslation}
              </Text>
            )}
          </View>
        </View>
      )}
    </View>
  );

  return (
    <View className="flex-row items-start gap-3 rounded-lg border border-border bg-card p-3">
      {lecture && (
        <Pressable
          onPress={() => void Linking.openURL(lecture)}
          accessibilityRole="link"
          accessibilityLabel={t('action.watch_video_lecture')}
          className="h-8 w-8 items-center justify-center rounded-md border border-border"
        >
          <Play size={16} color={ICON_PRIMARY} />
        </Pressable>
      )}
      <Pressable
        accessibilityRole="button"
        onPress={() => onOpen({ row, examples: customExamples })}
        className="flex-1"
      >
        {content}
      </Pressable>
    </View>
  );
}
