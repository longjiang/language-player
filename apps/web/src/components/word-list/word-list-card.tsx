'use client';
import { snippetContext } from '@/lib/saved-source-navigation';

import type { WordListWord } from '@langplayer/shared';
import { DictionaryEntryCard } from '@/components/dictionary-entry-card';
import { useGlyphLang } from '@/hooks/use-glyph-lang';
import { isLatinPhonetic } from '@langplayer/utils';

interface WordListCardProps {
  word: WordListWord;
  l1Code: string;
  l2Code: string;
  onClick: (word: WordListWord) => void;
}

/**
 * One word on the Word List grid (SPEC-126 § Word card).
 *
 * The card *is* the saved-words card: the same `DictionaryEntryCard` compact
 * variant, fed by the entry the endpoint already resolved. The two footer
 * props are what make it a word card rather than a dictionary advertisement —
 * no dictionary name, Bing Images only (ADR-0046's 2026-12-04 amendment).
 *
 * `entry` is typed nullable because the API reports it as such, but the
 * endpoint only indexes headwords its dictionary has, so the fallback is for a
 * row whose dictionary entry vanished between indexing and the request.
 */
export function WordListCard({ word, l1Code, l2Code, onClick }: WordListCardProps) {
  // SPEC-080 Rule 10: tag the fallback's phonetic reading so combining marks
  // reach the IPA-capable latin stack instead of the L1 UI family.
  const glyphLang = useGlyphLang(l2Code);
  if (!word.entry) {
    return (
      <div className="rounded-lg border bg-card p-3 text-sm shadow-sm">
        <span className="text-lg font-bold text-foreground">{word.head}</span>
        {word.pronunciation && (
          <span className={`ml-2 text-sm text-muted-foreground ${isLatinPhonetic(word.pronunciation) ? 'font-ipa' : 'font-ipa-tail'}`} lang={glyphLang} dir="ltr">{word.pronunciation}</span>
        )}
      </div>
    );
  }

  return (
    <DictionaryEntryCard
      entry={word.entry}
      variant="compact"
      l2Code={l2Code}
      l1Code={l1Code}
      onClick={() => onClick(word)}
      saveContext={{ form: word.head, text: word.head, ...snippetContext('dictionary','Dictionary') }}
      hideSourceName
      hideGoogleImages
    />
  );
}
