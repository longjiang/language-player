'use client';
import { useReviewPanel } from '@/lib/review-bridge';

import { useMemo } from 'react';
import { isContinua, type SketchExamplesResponse } from '@langplayer/shared';
import { sentenceContaining } from '@langplayer/utils';
import { useT } from '@/hooks/use-t';
import { useGlyphLang } from '@/hooks/use-glyph-lang';
import { baseCode } from '@/lib/language-data';
import { PYTHON_API_URL } from '@/lib/api-url';
import { Loader2, AlertCircle } from 'lucide-react';
import { useCorpusFetch } from './use-corpus-fetch';
import { useLazyTranslations } from '@/hooks/use-lazy-translations';
import { renderInlineMarkdown } from '@/components/text-action-panels';
import { snippetContext } from '@/lib/saved-source-navigation';
import { TokenizedText } from '@/components/tokenized-text';
import { TextActionMenu } from '@/components/text-action-menu';

interface CorpusExamplesProps {
  word: string;
  l2Code: string;
  l1Code?: string;
  /** Optional corpus override; null = let the backend auto-resolve. */
  corpname?: string | null;
  /** Word forms (head + variants + inflections) to highlight in each sentence. */
  highlightForms?: string[];
  /** Dictionary entry ids to highlight by identity (e.g. the entry being viewed). */
  highlightEntryIds?: string[];
}

/**
 * Example sentences (concordance) with optional parallel translation.
 * GET /sketch-engine/examples?word=&l2=&l1=  (ARCH-020 §7.2)
 */
export function CorpusExamples({ word, l2Code, l1Code = 'en', corpname = null, highlightForms = [], highlightEntryIds = [] }: CorpusExamplesProps) {
  const t = useT();
  const l2 = baseCode(l2Code);
  const glyphLang = useGlyphLang(l2Code);
  const corpnameParam = corpname ? `&corpname=${encodeURIComponent(corpname)}` : '';
  const url = `${PYTHON_API_URL}/sketch-engine/examples?word=${encodeURIComponent(word)}&l2=${l2}&l1=${baseCode(l1Code)}${corpnameParam}`;
  const { data, loading, error } = useCorpusFetch<SketchExamplesResponse>(url);
  useReviewPanel('examples', {
    state: () => ({
      loading, failed: !!error,
      rows: !loading && !error && data?.word === word ? data.examples.slice(0,10).map(({l1,l2,ref})=>({l1,l2,ref})) : null,
    }),
    act: () => false,
  });

  // Continua languages (CJK, Thai, Khmer, Lao, Burmese, Tibetan, Japanese,
  // Vietnamese…) are written without spaces — Sketch Engine returns the
  // sentence with a space between every token, so strip them to read naturally.
  const stripSpaces = isContinua(l2);

  // The trimmed sentence for each example (same truncation as the render below):
  // cut each Sketch Engine passage to the sentence containing the word (or any
  // of its inflected forms) via Intl.Segmenter-based segmentation.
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

  // Send the full highlight-form list per line so the server bolds EVERY
  // inflected/discovered form that appears in the sentence's translation.
  const highlightTermForms = useMemo(
    () => displayTexts.map(() => highlightForms),
    [displayTexts, highlightForms],
  );
  const { translations, containerRef } = useLazyTranslations({
    texts: displayTexts,
    l1: baseCode(l1Code),
    l2,
    forms: highlightTermForms,
  });

  if (loading) {
    return (
      <div className="flex items-center justify-center py-10">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300">
        <AlertCircle className="h-4 w-4 flex-shrink-0" />
        {t('error.failed_to_load', { status: error })}
      </div>
    );
  }

  if (!data || data.examples.length === 0) {
    return (
      <p className="py-6 text-center text-sm text-muted-foreground">
        {t('msg.no_examples_found_corpus', { term: word })}
      </p>
    );
  }

  return (
    <div ref={containerRef}>
      <ul className="divide-y divide-border">
        {data.examples.map((example, index) => {
          const display = displayTexts[index] ?? '';
          return (
            <li key={`${example.l2}-${index}`} data-translation-index={index} className="py-3">
              <TextActionMenu text={display} l2Code={l2} l1Code={l1Code} noMargin alwaysShow>
                <p lang={glyphLang} className="text-sm leading-relaxed text-foreground">
                  <TokenizedText
                    context={snippetContext('corpus','Corpus')}
                    text={display}
                    l2Code={l2}
                    // 1rem base, scaled by the user's zoom setting
                    textScale={1}
                    highlightSaved={false}
                    highlightForms={highlightForms}
                    highlightEntryIds={highlightEntryIds}
                  />
                </p>
                {translations[index] ? (
                  <p lang={baseCode(l1Code)} className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    {renderInlineMarkdown(translations[index]!, { markBold: true })}
                  </p>
                ) : null}
              </TextActionMenu>
              {example.ref ? (
                <p className="mt-1 text-xs text-muted-foreground">{example.ref}</p>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
