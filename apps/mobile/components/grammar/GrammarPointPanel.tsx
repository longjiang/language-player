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
  rowLectureUrl,
  rowTitle,
  type GrammarItemRow,
} from '@/lib/grammar';

/**
 * A grammar point's detail view, as the mobile Focus on Form dialog renders it (SPEC-121).
 *
 * This is the mobile counterpart of `apps/web/src/components/grammar/grammar-point-panel.tsx`:
 * same content, same order (point → examples → dictionary → study progress), ported rather than
 * re-invented. Two web-only affordances are gone on purpose — the category breadcrumb's links
 * (it was text there too) and the matched 2010 point's *link*, because mobile has no grammar
 * route to send the reader to yet.
 *
 * Translations are batched into one `/translate` call for the title and every sentence, rather
 * than one call per line: the dialog is long, and one request is what the textbook's own prose
 * already does.
 */
export function GrammarPointPanel({
  row,
  extraExamples = [],
  matchedBankLabel,
  showProgress = true,
}: {
  row: GrammarItemRow;
  /** Task-specific sentences, printed above the row's own (SPEC-121). */
  extraExamples?: string[];
  /** `code structure` of the matched 2010 point, when there is one. */
  matchedBankLabel?: string | null;
  showProgress?: boolean;
}) {
  const t = useT();
  const { l1Lang, l2Lang } = useLanguage();

  const title = rowTitle('2025', row);
  const examples = useMemo(() => {
    const own = rowExamples('2025', row);
    const seen = new Set(own);
    const custom = extraExamples.map((s) => s.trim()).filter((s) => s && !seen.has(s));
    return [...custom, ...own];
  }, [extraExamples, row]);

  // [title, ...examples] in one request; a failed or pending translation is simply absent.
  const lines = useMemo(() => [title, ...examples], [title, examples]);
  const translations = useTextListTranslation(lines, l1Lang.code, l2Lang.code, true);
  const translationAt = (index: number) => translations?.[index] ?? '';

  const highlight = useMemo(() => highlightForms('2025', row), [row]);
  const term = lookupTerm('2025', row);
  const lecture = rowLectureUrl('2025', row);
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
        <TokenizedText text={title} l2Code={l2Lang.code} highlightTerms={highlight} />
        {titleTranslation && titleTranslation !== title && (
          <Text className="mt-1 text-sm text-muted-foreground">{titleTranslation}</Text>
        )}
        <Text className="mt-1 text-sm text-muted-foreground">{rowGloss('2025', row) || '—'}</Text>

        {breadcrumb.length > 0 && (
          <Text className="mt-2 text-[11px] text-muted-foreground">{breadcrumb.join(' › ')}</Text>
        )}

        {matchedBankLabel && (
          <Text className="mt-2 text-xs text-muted-foreground">
            {t('label.matched_point')}: {matchedBankLabel}
          </Text>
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
                  <TokenizedText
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
          entry={entry}
          l2Code={l2Lang.code}
          l1Code={l1Lang.code}
          showDefinitionTab
          contextText={examples.join('\n')}
          contextForm={term}
          saveContext={{ form: term, text: examples.join('\n'), textTitle: t('title.grammar') }}
        />
      )}

      {/* 5. Study progress (SPEC-120). */}
      {showProgress && <GrammarCompleteButton row={row} />}
    </View>
  );
}

/**
 * Mark / unmark this point as studied.
 *
 * The same shape as web's: not optimistic, so the spinner is what the learner sees while the
 * write is in flight and the label flips only once it landed. A guest's mark is the device copy
 * and flips immediately.
 */
function GrammarCompleteButton({ row }: { row: GrammarItemRow }) {
  const t = useT();
  const { l2Lang } = useLanguage();
  const { isComplete, isPending, setComplete } = useGrammarProgress(l2Lang.code);
  const [busy, setBusy] = useState(false);

  const complete = isComplete('2025', row.id);
  const working = busy || isPending('2025', row.id);

  const onPress = async () => {
    if (working) return;
    setBusy(true);
    await setComplete('2025', row.id, !complete);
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
