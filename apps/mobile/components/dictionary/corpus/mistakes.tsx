import { makeMobileSnippet } from '@/lib/saved-source-navigation';
import React from 'react';
import { View, Text, ActivityIndicator } from 'react-native';
import type { SketchMistakesResponse } from '@langplayer/shared';
import { useT } from '@/hooks/use-t';
import { PYTHON_API_URL } from '@/lib/api-url';
import { ICON_MUTED } from '@/lib/theme-colors';
import { ErrorNotice } from '@/components/ui/error-notice';
import { useCorpusFetch } from './use-corpus-fetch';
import { TokenizedText } from '@/components/TokenizedText';

interface MistakesProps {
  word: string;
  /** Word forms to highlight in the mistake text (matches web). */
  highlightTerms?: string[];
}

/**
 * Chinese learner mistakes (guangwai corpus).
 * GET /sketch-engine/mistakes?word=  (ARCH-020 §7.4) — zh only.
 */
export function Mistakes({ word, highlightTerms = [] }: MistakesProps) {
  const t = useT();
  const url = `${PYTHON_API_URL}/sketch-engine/mistakes?word=${encodeURIComponent(word)}`;
  const { data, loading, error } = useCorpusFetch<SketchMistakesResponse>(url);

  if (loading) {
    return (
      <View className="items-center justify-center py-10">
        <ActivityIndicator size="large" color={ICON_MUTED} />
      </View>
    );
  }

  if (error) {
    return <ErrorNotice message={t('error.failed_to_load', { status: error })} />;
  }

  if (!data || data.mistakes.length === 0) {
    return (
      <Text className="py-6 text-center text-sm text-muted-foreground">
        {t('msg.no_mistakes_found', { term: word })}
      </Text>
    );
  }

  return (
    <View>
      <Text className="mb-2 text-xs text-muted-foreground">{t('corpus.mistake_description')}</Text>
      <View className="gap-2">
        {data.mistakes.map((mistake, index) => (
          <View key={index} className="rounded-lg border border-border bg-muted/30 p-3">
            {mistake.leftContext && (
              <Text className="mb-1 text-xs text-muted-foreground">{mistake.leftContext}</Text>
            )}
            <TokenizedText ctx={{source:makeMobileSnippet('corpus')}}
              text={`${mistake.left ?? ''}${word}${mistake.right ?? ''}`}
              l2Code="zh"
              textScale={1}
              highlightTerms={[word, ...highlightTerms]}
            />
            {mistake.rightContext && (
              <Text className="mt-1 text-xs text-muted-foreground">{mistake.rightContext}</Text>
            )}
            {mistake.errorType || mistake.proficiency || mistake.country ? (
              <View className="mt-1.5 flex-row flex-wrap items-center gap-2">
                {mistake.errorType ? (
                  <Text className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] text-highlight-foreground">
                    {mistake.errorType}
                  </Text>
                ) : null}
                {mistake.proficiency ? (
                  <Text className="text-[10px] text-muted-foreground">{mistake.proficiency}</Text>
                ) : null}
                {mistake.country?.name ? (
                  <Text className="text-[10px] text-muted-foreground">{mistake.country.name}</Text>
                ) : null}
              </View>
            ) : null}
          </View>
        ))}
      </View>
    </View>
  );
}
