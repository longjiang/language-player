import { makeMobileSnippet } from '@/lib/saved-source-navigation';
import React from 'react';
import { Linking, Text, View } from 'react-native';
import { Check, Play } from 'lucide-react-native';
import { useT } from '@/hooks/use-t';
import { useGrammarProgress } from '@/hooks/use-grammar-progress';
import { TokenizedText } from '@/components/TokenizedText';
import { Pressable } from '@/components/ui/pressable';
import { ICON_ON_PRIMARY, ICON_PRIMARY } from '@/lib/theme-colors';
import { log } from '@/lib/logger';
import {
  highlightForms,
  levelLabel,
  rowBreadcrumb,
  rowCode,
  rowGloss,
  rowKey,
  rowLectureUrl,
  rowLevel,
  rowTitle,
  type GrammarRow as GrammarRowData,
  type GrammarScale,
} from '@/lib/grammar';

/**
 * One point as a card (SPEC-119 § Mobile port, § Table's below-`sm` layout).
 *
 * The web row is a table line; mobile has no table, so the same content becomes a card: the
 * completion checkbox and the lecture button are **siblings** of the pressable body (two targets
 * that mean different things cannot be one button, and nesting them makes the inner one
 * unreachable), while the id, title, gloss, breadcrumb and level badge live inside it — like the
 * web row, where the id and a token tap are the only other targets.
 *
 * Tapping a token opens the dictionary popup and does not navigate: `TokenizedText` handles the
 * token press itself, so the card's own press never sees it.
 */
export function GrammarRow({
  scale,
  row,
  l2Code,
  onOpen,
}: {
  scale: GrammarScale;
  row: GrammarRowData;
  l2Code: string;
  onOpen: () => void;
}) {
  const t = useT();
  const code = rowCode(scale, row);
  const title = rowTitle(scale, row);
  const gloss = rowGloss(scale, row);
  const lecture = rowLectureUrl(scale, row);
  const breadcrumb = rowBreadcrumb(row);
  const level = rowLevel(scale, row);

  // Study progress (SPEC-120). The key is the row's routing id: the 2025 item
  // id, or the 2010 bank row id — not the 2010 `code`, which several rows share.
  const pointId = rowKey(scale, row);
  const { isComplete, isPending, setComplete } = useGrammarProgress(l2Code);
  const complete = isComplete(scale, pointId);
  const pending = isPending(scale, pointId);

  return (
    <View className="flex-row items-start gap-2 rounded-xl border border-border bg-card p-3">
      {/* Study progress: marking a point complete never navigates. */}
      <Pressable
        onPress={() => void setComplete(scale, pointId, !complete)}
        disabled={pending}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: complete, disabled: pending }}
        accessibilityLabel={complete ? t('action.unmark_complete') : t('action.mark_complete')}
        className={`mt-0.5 h-5 w-5 items-center justify-center rounded border ${
          complete ? 'border-primary bg-primary' : 'border-border'
        } ${pending ? 'opacity-60' : ''}`}
      >
        {complete && <Check size={12} color={ICON_ON_PRIMARY} />}
      </Pressable>

      <Pressable
        onPress={onOpen}
        accessibilityRole="button"
        accessibilityLabel={`${t('action.open')}: ${code}`}
        className="flex-1 gap-1"
      >
        <TokenizedText ctx={{source:makeMobileSnippet('grammar')}} text={title} l2Code={l2Code} highlightTerms={highlightForms(scale, row)} />
        <Text className="text-xs text-muted-foreground">{gloss || '—'}</Text>
        <View className="flex-row items-center gap-2">
          <Text className="font-mono text-xs text-primary">{code}</Text>
          <View className="rounded-full border border-border bg-muted px-2 py-0.5">
            <Text className="text-[11px] text-muted-foreground">
              HSK {levelLabel(scale, level)}
            </Text>
          </View>
        </View>
        {breadcrumb.length > 0 && (
          <Text className="text-[11px] text-muted-foreground/70">
            {breadcrumb.join(' › ')}
          </Text>
        )}
      </Pressable>

      {lecture && (
        <Pressable
          onPress={() => {
            log('[LP Mobile] grammar lecture opened for %s', code);
            void Linking.openURL(lecture);
          }}
          accessibilityRole="link"
          accessibilityLabel={`${t('action.watch_video_lecture')}: ${code}`}
          className="h-8 w-8 items-center justify-center rounded-md border border-border"
        >
          <Play size={14} color={ICON_PRIMARY} />
        </Pressable>
      )}
    </View>
  );
}
