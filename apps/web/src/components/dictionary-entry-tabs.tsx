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
  initialExplanation?: string;
  /** Omit while the popup has source context but no resolved dictionary entry. */
  entry?: DictionaryEntry;
  /** SPEC-148: context is the initial panel for an in-place lookup. */
  contextPanel?: React.ReactNode;
  selection?: string;
  onContextLemma?: (lemma: string, pos?: string) => void;
  /** Lookup surface after the popup finishes without an entry. */
  fallbackTerm?: string;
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
  contextPanel,
  selection,
  onContextLemma,
  initialExplanation,
  fallbackTerm,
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
  const initialTab = contextPanel ? 'context' : fallbackTerm ? 'external' : showDefinitionTab ? 'word' : 'examples';
  const [internalTab, setInternalTab] = useState<{ entryId?: string; key: string }>();
  const [scopeOverride, setScopeOverride] = useState<{ entryId: string; selection: string | undefined; useSelection: boolean }>();
  const entryId = entry?.id;
  const tabIdentity = embedded && selection ? selection : entryId;
  const useSelection = !!entryId && (scopeOverride?.entryId === entryId && scopeOverride.selection === selection
    ? scopeOverride.useSelection : !!selection && selection !== entry?.head);
  const setUseSelection = (value: boolean) => { if (entryId) setScopeOverride({ entryId, selection, useSelection: value }); };
  const tab = controlledTab ?? (internalTab?.entryId === tabIdentity ? internalTab?.key : undefined) ?? initialTab;

  const handleTabChange = (key: string) => {
    if (onTabChange) onTabChange(key);
    if (!isControlled) setInternalTab({ entryId: tabIdentity, key });
  };

  // Traditional-script form for CJK-friendly sources (e.g. Moedict in the
  // External Search tab) — mirrors the popup's traditionalForm derivation.
  const externalTraditional = useMemo(() => {
    const tr = entry?.han_script?.traditional ?? entry?.alternate;
    return tr && tr.trim() ? tr : undefined;
  }, [entry]);

  // ── Inflected search terms (SPEC-109: groups + loading feed the forms filter) ──
  const {
    allTerms,
    headTerm,
    kanaTerm,
    inflectedTerms,
    writtenTerms,
    hanForms,
    discoveredTerms,
    loading: inflectionsLoading,
  } = useInflectedSearchTerms(tab === 'context' ? null : entry ?? null, l2Code);
  // Stable id array so TokenizedText's highlightEntryIdSet memo doesn't churn.
  const corpusHighlightEntryIds = useMemo(() => entryId ? [entryId] : [], [entryId]);
  const head = entry?.head;
  // Stable forms array so the corpus sections don't re-derive/retranslate on
  // every parent render (they also feed the lazy-translation highlight terms).
  const corpusHighlightForms = useMemo(
    () => allTerms.length ? allTerms : head ? [head] : [],
    [allTerms, head],
  );

  const contextTab = { key: 'context', label: t('review.context_label'), icon: <BookOpen className="h-4 w-4" /> };
  const panelClass = embedded ? 'rounded-none border-0 bg-transparent' : 'shadow-sm';
  const panelPadding = embedded ? 'px-0 pt-4' : 'px-6 pt-4 pb-6';
  const externalTab = { key: 'external', label: t('action.external_search'), icon: <Globe className="h-4 w-4" /> };
  const explainTab = { key: 'deepseek', label: t('action.explain'), icon: <Sparkles className="h-4 w-4" /> };
  if (!entry) {
    const tabs = [...(contextPanel ? [contextTab] : []), ...(fallbackTerm ? [explainTab, externalTab] : [])];
    const selected = tabs.some(item => item.key === tab) ? tab : tabs[0]?.key;
    if (!selected) return null;
    return (
      <div onClick={(e) => e.stopPropagation()}>
        <TabbedPanel tabs={tabs} activeTab={selected} onTabChange={handleTabChange}
          className={panelClass} contentClassName={panelPadding} fitPopupTabs={embedded}>
          {selected === 'context' && contextPanel}
          {selected === 'deepseek' && fallbackTerm && <AiExplanation key={fallbackTerm} word={fallbackTerm}
            contextText={contextText} onContextLemma={onContextLemma} entryFound={false} autoLoad followUpPresets={DEFAULT_AI_FOLLOW_UPS} />}
          {selected === 'external' && fallbackTerm && <ExternalSearch term={fallbackTerm} l1Code={l1Code ?? 'en'} l2Code={l2Code} />}
        </TabbedPanel>
      </div>
    );
  }

  // Only languages with an inflection endpoint get the Conjugations tab
  // (e.g. hidden entirely for Chinese, Thai, Vietnamese). For pattern's
  // verb-only grid, a known noun/adjective entry has no table to show.
  const base = baseCode(l2Code);
  const hasInflections =
    isInflectable(base) && !impliesNoInflection(base, entry.part_of_speech);
  const inflectionsTab = { key: 'inflections', label: t('title.conjugations'), icon: <Binary className="h-4 w-4" /> };

  const tabs = showDefinitionTab
    ? [
        { key: 'word', label: t('title.dictionary'), icon: <BookOpen className="h-4 w-4" /> },
        { key: 'examples', label: embedded ? t('label.videos') : t('title.examples_from_videos'), icon: <Film className="h-4 w-4" /> },
        { key: 'deepseek', label: embedded ? t('action.explain') : t('action.let_ai_explain'), icon: <Sparkles className="h-4 w-4" /> },
        externalTab,
        { key: 'corpus', label: t('title.corpus'), icon: <Library className="h-4 w-4" /> },
        ...(hasInflections ? [inflectionsTab] : []),
      ]
    : [
        { key: 'examples', label: embedded ? t('label.videos') : t('title.examples_from_videos'), icon: <Film className="h-4 w-4" /> },
        { key: 'deepseek', label: embedded ? t('action.explain') : t('action.let_ai_explain'), icon: <Sparkles className="h-4 w-4" /> },
        externalTab,
        { key: 'corpus', label: t('title.corpus'), icon: <Library className="h-4 w-4" /> },
        ...(hasInflections ? [inflectionsTab] : []),
      ];

  if (contextPanel) {
    tabs.unshift(contextTab);
  }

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
        className={panelClass}
        contentClassName={panelPadding}
        fitPopupTabs={embedded}
      >
        {effectiveTab === 'context' && contextPanel}
        {(effectiveTab === 'deepseek' || effectiveTab === 'external') && selection && selection !== entry.head && (
          <div className="mb-2 flex flex-wrap gap-2">
            {[selection, entry.head].map((term, i) => (
              <button key={term} type="button" aria-pressed={useSelection === !i}
                className="rounded-md bg-muted px-3 py-2 text-sm aria-pressed:bg-highlight aria-pressed:text-highlight-foreground"
                onClick={() => setUseSelection(!i)}>{term}</button>
            ))}
          </div>
        )}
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
          <AiExplanation key={entry.id + ":" + String(useSelection)} initialExplanation={initialExplanation}
            word={useSelection && selection ? selection : entry.head}
        onContextLemma={!selection || useSelection || selection === entry.head ? onContextLemma : undefined}
            contextText={contextText}
            contextForm={useSelection ? undefined : contextForm}
            entryFound={true}
            autoLoad
            // Keep the historical one-tap preset follow-up buttons (Inflection
            // / Morphemes / Etymology / Syntax / Synonyms / Examples from
            // Videos) alongside the new free-form input.
            followUpPresets={DEFAULT_AI_FOLLOW_UPS}
            // Same term set the Examples tab's subs search uses — the AI
            // "Examples from Videos" follow-up must find the same videos.
            searchTerms={useSelection && selection ? [selection] : allTerms}
          />
        )}
        {effectiveTab === 'external' && (
          <ExternalSearch term={useSelection && selection ? selection : entry.head} l1Code={l1Code ?? 'en'} l2Code={l2Code} traditional={externalTraditional} />
        )}
        {/* Prefetch strategy: Examples/Images/Inflections stay mounted (hidden)
            so their fetches start as soon as the tabs mount or the entry changes.
            Switching tabs only toggles visibility, so nothing is loaded twice. */}
        {(!embedded || effectiveTab === 'examples') && (
          <div className={effectiveTab === 'examples' ? '' : 'hidden'}>
            <SubsSearchResults
              allTerms={allTerms}
              headTerm={headTerm}
              kanaTerm={kanaTerm}
              inflectedTerms={inflectedTerms}
              writtenTerms={writtenTerms}
              hanForms={hanForms}
              discoveredTerms={discoveredTerms}
              formsLoading={inflectionsLoading}
              embedded
            />
          </div>
        )}
        {(!embedded || effectiveTab === 'inflections') && (
          <div className={effectiveTab === 'inflections' ? '' : 'hidden'}>
            <InflectionTable
              head={entry.head}
              l2Code={l2Code}
              partOfSpeech={entry.part_of_speech}
              embedded
            />
          </div>
        )}
        {(!embedded || effectiveTab === 'corpus') && (
          <div className={effectiveTab === 'corpus' ? '' : 'hidden'}>
            <CorpusPanel
              word={entry.head}
              l2Code={l2Code}
              l1Code={l1Code}
              highlightForms={corpusHighlightForms}
              highlightEntryIds={corpusHighlightEntryIds}
            />
          </div>
        )}
      </TabbedPanel>
    </div>
  );
}
