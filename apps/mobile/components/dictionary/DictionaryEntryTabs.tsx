import React, { useState } from 'react';
import { View } from 'react-native';
import { isInflectable, type DictionaryEntry, type SavedWordContext } from '@langplayer/shared';
import { DEFAULT_AI_FOLLOW_UPS, impliesNoInflection } from '@langplayer/utils';
import { BookOpen, Film, Binary, Sparkles, Library, Globe } from 'lucide-react-native';
import { useT } from '@/hooks/use-t';
import { useLanguage } from '@/contexts/LanguageContext';
import { useInflectedSearchTerms } from '@/hooks/use-inflected-search-terms';
import { TabbedPanel } from '@/components/TabbedPanel';
import { DictionaryEntryCard } from '@/components/dictionary/DictionaryEntryCard';
import { SubsSearchResults } from '@/components/video/SubsSearchResults';
import { InflectionTable } from '@/components/InflectionTable';
import { AiExplanation } from '@/components/dictionary/AiExplanation';
import { CorpusPanel } from '@/components/dictionary/corpus/corpus-panel';
import { ExternalSearch } from '@/components/dictionary/ExternalSearch';
import { ICON_MUTED } from '@/lib/theme-colors';

interface DictionaryEntryTabsProps {
  entry: DictionaryEntry;
  /** Language-specific level label formatter (passed through to DictionaryEntryCard). */
  levelLabel?: (scale: string, value: string | number) => string;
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
  /** Called when the embedded DictionaryEntryCard is tapped. */
  onCardPress?: (entry: DictionaryEntry) => void;
  /** Controlled mode: which tab is active. When omitted, manages state internally. */
  activeTab?: string;
  /** Controlled mode: called when the active tab changes. */
  onTabChange?: (key: string) => void;
  /** When true, removes outer border/shadow from the TabbedPanel (for embedding inside another card). */
  embedded?: boolean;
  keyboardAwareParent?: boolean;
}

/**
 * Tabbed container for dictionary entry subsections: Examples, DeepSeek, Conjugations.
 * Optionally includes a "Dictionary" tab (first) that embeds DictionaryEntryCard.
 *
 * Uncontrolled mode (no activeTab/onTabChange): manages tab state internally.
 * Controlled mode: parent drives activeTab/onTabChange (used on the word detail page).
 */
export function DictionaryEntryTabs({
  entry,
  saveContext,
  l2Code,
  l1Code,
  showDefinitionTab = false,
  contextText,
  contextForm,
  onCardPress,
  activeTab: controlledTab,
  onTabChange,
  embedded = false,
  keyboardAwareParent,
}: DictionaryEntryTabsProps) {
  const t = useT();
  const { l1Lang, l2Lang } = useLanguage();
  const effectiveL1 = l1Code ?? l1Lang.code;
  const isControlled = controlledTab !== undefined;
  const [internalTab, setInternalTab] = useState<string>(showDefinitionTab ? 'word' : 'examples');
  const tab = isControlled ? controlledTab : internalTab;

  const handleTabChange = (key: string) => {
    if (onTabChange) onTabChange(key);
    if (!isControlled) setInternalTab(key);
  };

  // ── Inflected search terms (SPEC-109: groups + loading feed the forms filter) ──
  const {
    allTerms,
    headTerm,
    kanaTerm,
    inflectedTerms,
    loading: formsLoading,
  } = useInflectedSearchTerms(entry, l2Code);

  // Only languages with an inflection endpoint get the Conjugations tab
  // (e.g. hidden entirely for Chinese, Thai, Vietnamese). For pattern's
  // verb-only grid, a known noun/adjective entry has no table to show.
  const hasInflections =
    isInflectable(l2Code) && !impliesNoInflection(l2Code, entry.part_of_speech);
  const inflectionsTab = { key: 'inflections', label: t('title.conjugations'), icon: () => <Binary size={14} color={ICON_MUTED} /> };
  const corpusTab = { key: 'corpus', label: t('title.corpus'), icon: () => <Library size={14} color={ICON_MUTED} /> };
  const externalTab = { key: 'external', label: t('action.external_search'), icon: () => <Globe size={14} color={ICON_MUTED} /> };

  const tabs = showDefinitionTab
    ? [
        { key: 'word', label: t('title.dictionary'), icon: () => <BookOpen size={14} color={ICON_MUTED} /> },
        { key: 'examples', label: t('title.examples_from_videos'), icon: () => <Film size={14} color={ICON_MUTED} /> },
        { key: 'deepseek', label: t('action.let_ai_explain'), icon: () => <Sparkles size={14} color={ICON_MUTED} /> },
        externalTab,
        corpusTab,
        ...(hasInflections ? [inflectionsTab] : []),
      ]
    : [
        { key: 'examples', label: t('title.examples_from_videos'), icon: () => <Film size={14} color={ICON_MUTED} /> },
        { key: 'deepseek', label: t('action.let_ai_explain'), icon: () => <Sparkles size={14} color={ICON_MUTED} /> },
        externalTab,
        corpusTab,
        ...(hasInflections ? [inflectionsTab] : []),
      ];

  // If the language has no inflections but the (possibly controlled) tab is
  // still 'inflections' — e.g. navigating from a ja entry to a zh entry on the
  // same detail page — fall back so the panel never renders empty. Also fall
  // back for a persisted 'images' tab after the in-app image gallery was
  // removed (image search now lives on the "search images" link).
  const effectiveTab = tab === 'images'
    ? (showDefinitionTab ? 'word' : 'examples')
    : !hasInflections && tab === 'inflections'
      ? (showDefinitionTab ? 'word' : 'examples')
      : tab;

  // Tab content panels — order must match the tabs array above
  const wordPanel = (
    <View className={embedded ? 'px-0 pt-4' : 'p-4'}>
      <DictionaryEntryCard
        entry={entry}
        variant="full"
        l2Code={l2Code}
        l1Code={effectiveL1}
        saveContext={saveContext}
        onPress={onCardPress}
      />
    </View>
  );
  const examplesPanel = (
    <SubsSearchResults
      allTerms={allTerms}
      headTerm={headTerm}
      kanaTerm={kanaTerm}
      inflectedTerms={inflectedTerms}
      formsLoading={formsLoading}
    />
  );
  const deepseekPanel = (
    <View className={embedded ? 'px-0 pt-4' : 'p-4'}>
      <AiExplanation
        keyboardAwareParent={keyboardAwareParent}
        word={entry.head}
        contextText={contextText}
        contextForm={contextForm}
        entryFound={true}
        autoLoad
        // Keep the historical one-tap preset follow-up buttons (Inflection /
        // Morphemes / Etymology / Syntax / Synonyms / Examples from Videos)
        // alongside the new free-form input.
        followUpPresets={DEFAULT_AI_FOLLOW_UPS}
        // Same term set the Examples tab's subs search uses — the AI
        // "Examples from Videos" follow-up must find the same videos.
        searchTerms={allTerms}
      />
    </View>
  );
  const inflectionsPanel = (
    <View className={embedded ? 'px-0 pt-4' : 'p-4'}>
      <InflectionTable
        head={entry.head}
        l2Code={l2Code}
        partOfSpeech={entry.part_of_speech}
        embedded
      />
    </View>
  );
  const corpusPanel = (
    <View className={embedded ? 'px-0 pt-4' : 'p-4'}>
      <CorpusPanel
        word={entry.head}
        l2Code={l2Code}
        l1Code={effectiveL1}
        highlightForms={allTerms.length ? allTerms : [entry.head]}
      />
    </View>
  );
  const externalPanel = (
    <View className={embedded ? 'px-0 pt-4' : 'p-4'}>
      <ExternalSearch term={entry.head} l1Code={effectiveL1} l2Code={l2Code} l2Name={l2Lang.name} />
    </View>
  );

  const children = showDefinitionTab
    ? [wordPanel, examplesPanel, deepseekPanel, externalPanel, corpusPanel, ...(hasInflections ? [inflectionsPanel] : [])]
    : [examplesPanel, deepseekPanel, externalPanel, corpusPanel, ...(hasInflections ? [inflectionsPanel] : [])];

  return (
    <TabbedPanel
      tabs={tabs}
      activeTab={tab}
      onTabChange={handleTabChange}
      className={embedded ? 'rounded-none border-0 bg-transparent' : undefined}
      contentClassName=""
    >
      {children}
    </TabbedPanel>
  );
}
