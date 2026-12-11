'use client';

import { useMemo, useState } from 'react';
import { isInflectable, type DictionaryEntry, type SavedWordContext } from '@langplayer/shared';
import { DEFAULT_AI_FOLLOW_UPS, impliesNoInflection } from '@langplayer/utils';
import { BookOpen, Film, Binary, Sparkles, Library, Globe } from 'lucide-react';
import { useT } from '@/hooks/use-t';
import { baseCode } from '@/lib/language-data';
import { useInflectedSearchTerms } from '@/hooks/use-inflected-search-terms';
import { TabbedPanel } from '@/components/tabbed-panel';
import { DictionaryEntryCard } from '@/components/dictionary-entry-card';
import { SubsSearchResults } from '@/components/video/subs-search-results';
import { InflectionTable } from '@/components/inflection-table';
import { AiExplanation } from '@/components/ai-explanation';
import { CorpusPanel } from '@/components/dictionary/corpus/corpus-panel';
import { ExternalSearch } from '@/components/dictionary/external-search';

interface DictionaryEntryTabsProps {
  entry: DictionaryEntry;
  /** Context for the save/bookmark button (passed through to DictionaryEntryCard). */
  saveContext?: SavedWordContext;
  /** ISO 639-1 code of the target language. */
  l2Code: string;
  /** ISO 639-1 code of the user's L1. */
  l1Code?: string;
  /** When true, includes a "Dictionary" tab as the first tab embedding DictionaryEntryCard. */
  showDefinitionTab?: boolean;
  /** Optional surrounding text context for DeepSeek explanation. */
  contextText?: string;
  /** Optional inflected form of the word as it appears in contextText. */
  contextForm?: string;
  /** Called when the embedded DictionaryEntryCard's "Open in Dictionary" button is clicked. */
  onCardClick?: (entry: DictionaryEntry) => void;
  /** Controlled mode: which tab is active. When omitted, manages state internally. */
  activeTab?: string;
  /** Controlled mode: called when the active tab changes. */
  onTabChange?: (key: string) => void;
  /** When true, removes outer border/shadow from the TabbedPanel (for embedding inside another card). */
  embedded?: boolean;
}

/**
 * Tabbed container for dictionary entry subsections: Examples, DeepSeek,
 * Conjugations, Images, Corpus (Sketch Engine). Optionally includes a
 * "Dictionary" tab (first) that embeds DictionaryEntryCard.
 *
 * Uncontrolled mode (no activeTab/onTabChange): manages tab state internally.
 * Controlled mode: parent drives activeTab/onTabChange (used on the entry detail page).
 */
export function DictionaryEntryTabs({
  entry,
  saveContext,
  l2Code,
  l1Code,
  showDefinitionTab = false,
  contextText,
  contextForm,
  onCardClick,
  activeTab: controlledTab,
  onTabChange,
  embedded = false,
}: DictionaryEntryTabsProps) {
  const t = useT();
  const isControlled = controlledTab !== undefined;
  const [internalTab, setInternalTab] = useState<string>(showDefinitionTab ? 'word' : 'examples');
  const tab = isControlled ? controlledTab : internalTab;

  const handleTabChange = (key: string) => {
    if (onTabChange) onTabChange(key);
    if (!isControlled) setInternalTab(key);
  };

  // Traditional-script form for CJK-friendly sources (e.g. Moedict in the
  // External Search tab) — mirrors the popup's traditionalForm derivation.
  const externalTraditional = useMemo(() => {
    const tr = entry.han_script?.traditional ?? entry.alternate;
    return tr && tr.trim() ? tr : undefined;
  }, [entry]);

  // ── Inflected search terms (SPEC-109: groups + loading feed the forms filter) ──
  const {
    allTerms,
    headTerm,
    kanaTerm,
    inflectedTerms,
    loading: inflectionsLoading,
  } = useInflectedSearchTerms(entry, l2Code);
  // Stable id array so TokenizedText's highlightEntryIdSet memo doesn't churn.
  const corpusHighlightEntryIds = useMemo(() => [entry.id], [entry.id]);
  // Stable forms array so the corpus sections don't re-derive/retranslate on
  // every parent render (they also feed the lazy-translation highlight terms).
  const corpusHighlightForms = useMemo(
    () => (allTerms.length ? allTerms : [entry.head]),
    [allTerms, entry.head],
  );

  // Only languages with an inflection endpoint get the Conjugations tab
  // (e.g. hidden entirely for Chinese, Thai, Vietnamese). For pattern's
  // verb-only grid, a known noun/adjective entry has no table to show.
  const base = baseCode(l2Code);
  const hasInflections =
    isInflectable(base) && !impliesNoInflection(base, entry.part_of_speech);
  const inflectionsTab = { key: 'inflections', label: t('title.conjugations'), icon: <Binary className="h-4 w-4" /> };
  const externalTab = { key: 'external', label: t('action.external_search'), icon: <Globe className="h-4 w-4" /> };

  const tabs = showDefinitionTab
    ? [
        { key: 'word', label: t('title.dictionary'), icon: <BookOpen className="h-4 w-4" /> },
        { key: 'examples', label: t('title.examples_from_videos'), icon: <Film className="h-4 w-4" /> },
        { key: 'deepseek', label: t('action.let_ai_explain'), icon: <Sparkles className="h-4 w-4" /> },
        externalTab,
        { key: 'corpus', label: t('title.corpus'), icon: <Library className="h-4 w-4" /> },
        ...(hasInflections ? [inflectionsTab] : []),
      ]
    : [
        { key: 'examples', label: t('title.examples_from_videos'), icon: <Film className="h-4 w-4" /> },
        { key: 'deepseek', label: t('action.let_ai_explain'), icon: <Sparkles className="h-4 w-4" /> },
        externalTab,
        { key: 'corpus', label: t('title.corpus'), icon: <Library className="h-4 w-4" /> },
        ...(hasInflections ? [inflectionsTab] : []),
      ];

  // If the language has no inflections but the (possibly controlled) tab is
  // still 'inflections' — e.g. navigating from a ja entry to a zh entry on the
  // same detail page — fall back so the panel never renders empty. Also fall
  // back for a persisted album 'images' tab after the in-app image gallery was
  // removed (image search now lives on the "search images" link).
  const effectiveTab = tab === 'images'
    ? (showDefinitionTab ? 'word' : 'examples')
    : !hasInflections && tab === 'inflections'
      ? (showDefinitionTab ? 'word' : 'examples')
      : tab;

  return (
    <div onClick={(e) => e.stopPropagation()}>
      <TabbedPanel
        tabs={tabs}
        activeTab={effectiveTab}
        onTabChange={handleTabChange}
        className={embedded ? 'rounded-none border-0 bg-transparent' : 'shadow-sm'}
        contentClassName={embedded ? 'px-0 pt-4' : 'px-6 pt-4 pb-6'}
      >
        {effectiveTab === 'word' && (
          <DictionaryEntryCard
            entry={entry}
            variant="full"
            l2Code={l2Code}
            l1Code={l1Code}
            saveContext={saveContext}
            headingLevel="h2"
            onClick={onCardClick}
          />
        )}
        {effectiveTab === 'deepseek' && (
          <AiExplanation
            word={entry.head}
            contextText={contextText}
            contextForm={contextForm}
            entryFound={true}
            autoLoad
            // Keep the historical one-tap preset follow-up buttons (Inflection
            // / Morphemes / Etymology / Syntax / Synonyms / Examples from
            // Videos) alongside the new free-form input.
            followUpPresets={DEFAULT_AI_FOLLOW_UPS}
            // Same term set the Examples tab's subs search uses — the AI
            // "Examples from Videos" follow-up must find the same videos.
            searchTerms={allTerms}
          />
        )}
        {effectiveTab === 'external' && (
          <ExternalSearch term={entry.head} l1Code={l1Code ?? 'en'} l2Code={l2Code} traditional={externalTraditional} />
        )}
        {/* Prefetch strategy: Examples/Images/Inflections stay mounted (hidden)
            so their fetches start as soon as the tabs mount or the entry changes.
            Switching tabs only toggles visibility, so nothing is loaded twice. */}
        <div className={effectiveTab === 'examples' ? '' : 'hidden'}>
          <SubsSearchResults
            allTerms={allTerms}
            headTerm={headTerm}
            kanaTerm={kanaTerm}
            inflectedTerms={inflectedTerms}
            formsLoading={inflectionsLoading}
            embedded
          />
        </div>
        <div className={effectiveTab === 'inflections' ? '' : 'hidden'}>
          <InflectionTable
            head={entry.head}
            l2Code={l2Code}
            partOfSpeech={entry.part_of_speech}
            embedded
          />
        </div>
        <div className={effectiveTab === 'corpus' ? '' : 'hidden'}>
          <CorpusPanel
            word={entry.head}
            l2Code={l2Code}
            l1Code={l1Code}
            highlightForms={corpusHighlightForms}
            highlightEntryIds={corpusHighlightEntryIds}
          />
        </div>
      </TabbedPanel>
    </div>
  );
}
