import { makeMobileSnippet } from '@/lib/saved-source-navigation';
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, Text, View } from 'react-native';
import { Check, Play } from 'lucide-react-native';
import type { DictionaryEntry } from '@langplayer/shared';
import { useT } from '@/hooks/use-t';
import { useLanguage } from '@/contexts/LanguageContext';
import { useTextListTranslation } from '@/hooks/use-text-list-translation';
import { useGrammarProgress } from '@/hooks/use-grammar-progress';
import { TokenizedText } from '@/components/TokenizedText';
import { DictionaryEntryTabs } from '@/components/dictionary/DictionaryEntryTabs';
import { lookupL1Text } from '@/lib/l1-lookup';
import { ICON_MUTED, ICON_ON_PRIMARY } from '@/lib/theme-colors';
import { log } from '@/lib/logger';
import {
  highlightForms,
  lookupTerm,
  rowBreadcrumb,
  rowExamples,
  rowGloss,
  rowKey,
  rowLectureUrl,
  rowTitle,
  type GrammarRow,
  type GrammarScale,
} from '@/lib/grammar';

/**
 * A grammar point's detail body, for both scales (SPEC-119 § Detail page / § Mobile port).
 *
 * This is the mobile counterpart of `apps/web/src/components/grammar/grammar-point-panel.tsx` and
 * the body of the browser's detail route as well as the Focus on Form dialog (SPEC-121) — one
 * implementation, so the two surfaces cannot drift. It takes the scale because the 2010 bank rows
 * read every column differently from the 2025 items (SPEC-119 § Risks: two schemas), and it takes
 * the matched 2010 point as a callback rather than a URL because only the caller knows the route.
 *
 * Order is the spec's: the point (title, gloss, breadcrumb, matched point, lecture) → examples →
 * dictionary → study progress. Translations are batched into one `/translate` call for the title
 * and every sentence, as the dialog already did.
 */
export function GrammarPointPanel({
  row,
  scale,
  extraExamples = [],
  matchedBank = null,
  showProgress = true,
  keyboardAwareParent,
}: {
  row: GrammarRow;
  scale: GrammarScale;
  /** Task-specific sentences, printed above the row's own (SPEC-121). */
  extraExamples?: string[];
  /** The matched 2010 point, as a label + navigation callback, when there is one. */
  matchedBank?: { label: string; onPress: () => void } | null;
  showProgress?: boolean;
  keyboardAwareParent?: boolean;
}) {
  const t = useT();
  const { l1Lang, l2Lang } = useLanguage();

  const title = rowTitle(scale, row);
  const examples = useMemo(() => {
    const own = rowExamples(scale, row);
    const seen = new Set(own);
    const custom = extraExamples.map((s) => s.trim()).filter((s) => s && !seen.has(s));
    return [...custom, ...own];
  }, [extraExamples, row, scale]);

  // [title, ...examples] in one request; a failed or pending translation is simply absent.
  const lines = useMemo(() => [title, ...examples], [title, examples]);
  const translations = useTextListTranslation(lines, l1Lang.code, l2Lang.code, true);
  const translationAt = (index: number) => translations?.[index] ?? '';

  const highlight = useMemo(() => highlightForms(scale, row), [row, scale]);
  const term = lookupTerm(scale, row);
  const lecture = rowLectureUrl(scale, row);
  const breadcrumb = rowBreadcrumb(row);

  const [entry, setEntry] = useState<DictionaryEntry | null>(null);
  useEffect(() => {
    if (!term) {
      setEntry(null);
      return;
    }
    let cancelled = false;
    setEntry(null);
    lookupL1Text(term, l2Lang.code, l1Lang.code)
      .then((results) => {
        if (cancelled) return;
        setEntry(results[0] ?? null);
        log('[LP Mobile] grammar lookup %s -> %d entr(ies)', term, results.length);
      })
      .catch(() => {
        if (!cancelled) setEntry(null);
      });
    return () => {
      cancelled = true;
    };
  }, [term, l1Lang.code, l2Lang.code]);

  const titleTranslation = translationAt(0);

  return (
    <View className="gap-4">
      {/* 1. The point. */}
      <View className="rounded-lg border border-border bg-card p-4">
        <TokenizedText ctx={{source:makeMobileSnippet('grammar')}} text={title} l2Code={l2Lang.code} highlightTerms={highlight} />
        {titleTranslation && titleTranslation !== title && (
          <Text className="mt-1 text-sm text-muted-foreground">{titleTranslation}</Text>
        )}
        <Text className="mt-1 text-sm text-muted-foreground">{rowGloss(scale, row) || '—'}</Text>

        {breadcrumb.length > 0 && (
          <Text className="mt-2 text-[11px] text-muted-foreground">{breadcrumb.join(' › ')}</Text>
        )}

        {matchedBank && (
          <Pressable
            onPress={matchedBank.onPress}
            accessibilityRole="link"
            className="mt-2 self-start"
          >
            <Text className="text-xs text-muted-foreground">
              {t('label.matched_point')}:{' '}
              <Text className="text-primary underline">{matchedBank.label}</Text>
            </Text>
          </Pressable>
        )}

        {lecture && (
          <Pressable
            onPress={() => void Linking.openURL(lecture)}
            accessibilityRole="link"
            className="mt-3 flex-row items-center gap-2 self-start rounded-md bg-primary px-3 py-1.5"
          >
            <Play size={14} color={ICON_ON_PRIMARY} />
            <Text className="text-sm text-primary-foreground">
              {t('action.watch_video_lecture')}
            </Text>
          </Pressable>
        )}
      </View>

      {/* 2. Examples, tokenized, with an LLM translation per sentence. */}
      {examples.length > 0 && (
        <View className="rounded-lg border border-border bg-card p-4">
          <Text className="mb-2 text-sm font-medium text-foreground">{t('title.examples')}</Text>
          <View className="gap-3">
            {examples.map((sentence, i) => {
              const translation = translationAt(i + 1);
              return (
                <View key={sentence}>
                  <TokenizedText ctx={{source:makeMobileSnippet('grammar')}}
                    text={sentence}
                    l2Code={l2Lang.code}
                    highlightTerms={highlight}
                  />
                  {translation && translation !== sentence && (
                    <Text className="mt-0.5 text-xs italic text-muted-foreground">
                      {translation}
                    </Text>
                  )}
                </View>
              );
            })}
          </View>
        </View>
      )}

      {/* 4. Dictionary. */}
      {term && entry && (
        <DictionaryEntryTabs
          keyboardAwareParent={keyboardAwareParent}
          entry={entry}
          l2Code={l2Lang.code}
          l1Code={l1Lang.code}
          showDefinitionTab
          contextText={examples.join('\n')}
          contextForm={term}
          saveContext={{ source:makeMobileSnippet('grammar'), form: term, text: examples.join('\n'), textTitle: t('title.grammar') }}
        />
      )}

      {/* 5. Study progress (SPEC-120). */}
      {showProgress && (
        <GrammarCompleteButton scale={scale} pointId={rowKey(scale, row)} l2Code={l2Lang.code} />
      )}
    </View>
  );
}

/**
 * Mark / unmark this point as studied.
 *
 * The same shape as web's: not optimistic, so the spinner is what the learner sees while the
 * write is in flight and the label flips only once it landed. A guest's mark is the device copy
 * and flips immediately. The scale is part of the record, so a 2025 point and a 2010 row with the
 * same id do not share a tick.
 */
function GrammarCompleteButton({
  scale,
  pointId,
  l2Code,
}: {
  scale: GrammarScale;
  pointId: string;
  l2Code: string;
}) {
  const t = useT();
  const { isComplete, isPending, setComplete } = useGrammarProgress(l2Code);
  const [busy, setBusy] = useState(false);

  const complete = isComplete(scale, pointId);
  const working = busy || isPending(scale, pointId);

  const onPress = async () => {
    if (working) return;
    setBusy(true);
    await setComplete(scale, pointId, !complete);
    setBusy(false);
  };

  return (
    <Pressable
      onPress={onPress}
      disabled={working}
      accessibilityRole="button"
      accessibilityState={{ disabled: working, selected: complete }}
      className={`mt-2 flex-row items-center gap-2 self-start rounded-md px-4 py-2 ${
        complete ? 'border border-border' : 'bg-primary'
      } ${working ? 'opacity-60' : ''}`}
    >
      {working ? (
        <ActivityIndicator size="small" color={complete ? ICON_MUTED : ICON_ON_PRIMARY} />
      ) : complete ? (
        <Check size={16} color={ICON_MUTED} />
      ) : null}
      <Text
        className={`text-sm ${complete ? 'text-foreground' : 'text-primary-foreground'}`}
      >
        {complete ? t('action.unmark_complete') : t('action.mark_complete')}
      </Text>
    </Pressable>
  );
}
