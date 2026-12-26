import { useMeasuredTranslationRows } from '@/components/TranslationDemandViewport';
import { makeMobileSnippet } from '@/lib/saved-source-navigation';
import React, { useMemo } from 'react';
import { View, Text, ActivityIndicator } from 'react-native';
import { isContinua, type SketchExamplesResponse } from '@langplayer/shared';
import { sentenceContaining } from '@langplayer/utils';
import { useT } from '@/hooks/use-t';
import { PYTHON_API_URL } from '@/lib/api-url';
import { ICON_MUTED } from '@/lib/theme-colors';
import { ErrorNotice } from '@/components/ui/error-notice';
import { useCorpusFetch } from './use-corpus-fetch';
import { useCorpusTranslations } from './use-corpus-translations';
import { TokenizedText } from '@/components/TokenizedText';
import { TextActionMenu } from '@/components/TextActionMenu';
import { renderInlineMarkdown } from '@/lib/inline-markdown';

interface CorpusExamplesProps {
  word: string;
  l2Code: string;
  l1Code?: string;
  /** Optional corpus override; null = let the backend auto-resolve. */
  corpname?: string | null;
  /** Word forms (head + variants + inflections) to highlight in each sentence. */
  highlightForms?: string[];
}

/**
 * Example sentences (concordance) with optional parallel translation.
 * GET /sketch-engine/examples?word=&l2=&l1=  (ARCH-020 §7.2)
 */
export function CorpusExamples({ word, l2Code, l1Code = 'en', corpname = null, highlightForms = [] }: CorpusExamplesProps) {
  const t = useT();
  const demand=useMeasuredTranslationRows(true);
  const l2 = l2Code.split('-')[0];
  const corpnameParam = corpname ? `&corpname=${encodeURIComponent(corpname)}` : '';
  const url = `${PYTHON_API_URL}/sketch-engine/examples?word=${encodeURIComponent(word)}&l2=${l2}&l1=${l1Code.split('-')[0]}${corpnameParam}`;
  const { data, loading, error } = useCorpusFetch<SketchExamplesResponse>(url);

  const stripSpaces = isContinua(l2);

  // Trim each passage to the sentence containing the word (or an inflected form).
  const displayTexts = useMemo(() => {
    if (!data) return [];
    const searchForms = highlightForms.length > 0 ? highlightForms : [word];
    return data.examples.map((example) => {
      const sentence = stripSpaces ? example.l2.replace(/ /g, '') : example.l2;
      let hitOffset = -1;
      for (const f of searchForms) {
        if (!f) continue;
        const i = sentence.indexOf(f);
        if (i !== -1 && (hitOffset === -1 || i < hitOffset)) hitOffset = i;
      }
      return hitOffset !== -1 ? sentenceContaining(sentence, hitOffset, l2) : sentence;
    });
  }, [data, stripSpaces, l2, highlightForms, word]);

  const keys=displayTexts.map((_,i)=>JSON.stringify([word,corpname,i]));
  const { translations } = useCorpusTranslations(
    displayTexts,
    l1Code.split('-')[0],
    l2,
    displayTexts.map(() => highlightForms),
    keys, demand.visible,
  );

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

  if (!data || data.examples.length === 0) {
    return (
      <Text className="py-6 text-center text-sm text-muted-foreground">
        {t('msg.no_examples_found_corpus', { term: word })}
      </Text>
    );
  }

  return (
    <View>
      {data.examples.map((example, index) => {
        const display = displayTexts[index] ?? '';
        return (
          <View key={`${example.l2}-${index}`} {...demand.rowProps(keys[index]!)} className="border-b border-border py-3">
            <TextActionMenu className="w-full" text={display} l2Code={l2} l1Code={l1Code.split('-')[0]}>
              <TokenizedText ctx={{source:makeMobileSnippet('corpus')}} text={display} l2Code={l2} highlightTerms={highlightForms} textScale={1} />
            </TextActionMenu>
            {translations[index] ? (
              <Text className="mt-1 text-xs leading-relaxed text-muted-foreground/70">
                {renderInlineMarkdown(translations[index]!, { markBold: true })}
              </Text>
            ) : null}
            {example.ref ? (
              <Text className="mt-1 text-xs text-muted-foreground/70">{example.ref}</Text>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}
