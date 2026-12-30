import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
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
import { usePalette } from '@/hooks/use-palette';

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
  onCardPress,
  activeTab: controlledTab,
  onTabChange,
  embedded = false,
  keyboardAwareParent,
}: DictionaryEntryTabsProps) {
  const t = useT();
  const colors = usePalette();
  const { l1Lang, l2Lang } = useLanguage();
  const effectiveL1 = l1Code ?? l1Lang.code;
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

  // ── Inflected search terms (SPEC-109: groups + loading feed the forms filter) ──
  const {
    allTerms,
    headTerm,
    kanaTerm,
    inflectedTerms,
    writtenTerms,
    hanForms,
    loading: formsLoading,
  } = useInflectedSearchTerms(tab === 'context' ? null : entry ?? null, l2Code);

  const contextTab = { key: 'context', label: t('review.context_label'), icon: () => <BookOpen size={14} color={colors.mutedForeground} /> };
  const externalTab = { key: 'external', label: t('action.external_search'), icon: () => <Globe size={14} color={colors.mutedForeground} /> };
  const explainTab = { key: 'deepseek', label: t('action.explain'), icon: () => <Sparkles size={14} color={colors.mutedForeground} /> };
  if (!entry) {
    const tabs = [...(contextPanel ? [contextTab] : []), ...(fallbackTerm ? [explainTab, externalTab] : [])];
    const selected = tabs.some(item => item.key === tab) ? tab : tabs[0]?.key;
    if (!selected) return null;
    const panels = fallbackTerm ? [
      <View key="explain" className="pt-4">
        {selected === 'deepseek' && <AiExplanation key={fallbackTerm} word={fallbackTerm} contextText={contextText}
          onContextLemma={onContextLemma} entryFound={false} autoLoad keyboardAwareParent={keyboardAwareParent} followUpPresets={DEFAULT_AI_FOLLOW_UPS} />}
      </View>,
      <View key="external" className="pt-4">
        {selected === 'external' && <ExternalSearch term={fallbackTerm} l1Code={effectiveL1} l2Code={l2Code} l2Name={l2Lang.name} />}
      </View>,
    ] : [];
    return (
      <TabbedPanel tabs={tabs} activeTab={selected} onTabChange={handleTabChange}
        className={embedded ? 'rounded-none border-0 bg-transparent' : undefined} contentClassName="" fitPopupTabs={embedded}>
        {contextPanel ? [contextPanel, ...panels] : panels}
      </TabbedPanel>
    );
  }

  // Only languages with an inflection endpoint get the Conjugations tab
  // (e.g. hidden entirely for Chinese, Thai, Vietnamese). For pattern's
  // verb-only grid, a known noun/adjective entry has no table to show.
  const hasInflections =
    isInflectable(l2Code) && !impliesNoInflection(l2Code, entry.part_of_speech);
  const inflectionsTab = { key: 'inflections', label: t('title.conjugations'), icon: () => <Binary size={14} color={colors.mutedForeground} /> };
  const corpusTab = { key: 'corpus', label: t('title.corpus'), icon: () => <Library size={14} color={colors.mutedForeground} /> };

  const tabs = showDefinitionTab
    ? [
        { key: 'word', label: t('title.dictionary'), icon: () => <BookOpen size={14} color={colors.mutedForeground} /> },
        { key: 'examples', label: embedded ? t('label.videos') : t('title.examples_from_videos'), icon: () => <Film size={14} color={colors.mutedForeground} /> },
        { key: 'deepseek', label: embedded ? t('action.explain') : t('action.let_ai_explain'), icon: () => <Sparkles size={14} color={colors.mutedForeground} /> },
        externalTab,
        corpusTab,
        ...(hasInflections ? [inflectionsTab] : []),
      ]
    : [
        { key: 'examples', label: embedded ? t('label.videos') : t('title.examples_from_videos'), icon: () => <Film size={14} color={colors.mutedForeground} /> },
        { key: 'deepseek', label: embedded ? t('action.explain') : t('action.let_ai_explain'), icon: () => <Sparkles size={14} color={colors.mutedForeground} /> },
        externalTab,
        corpusTab,
        ...(hasInflections ? [inflectionsTab] : []),
      ];

  if (contextPanel) {
    tabs.unshift(contextTab);
  }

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
  const scope = selection && selection !== entry.head ? (
    <View className="flex-row flex-wrap gap-2">
      {[selection, entry.head].map((term, i) => (
        <Pressable key={term} accessibilityRole="button" accessibilityState={{selected: useSelection === !i}}
          className={useSelection === !i ? 'rounded-md bg-highlight p-2' : 'rounded-md bg-muted p-2'}
          onPress={() => setUseSelection(!i)}>
          <Text className={useSelection === !i ? 'text-highlight-foreground' : 'text-foreground'}>{term}</Text>
        </Pressable>
      ))}
    </View>
  ) : null;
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
      writtenTerms={writtenTerms}
      hanForms={hanForms}
      formsLoading={formsLoading}
    />
  );
  const deepseekPanel = (
    <View className={embedded ? 'px-0 pt-4' : 'p-4'}>
      {scope}
      <AiExplanation key={entry.id + ":" + String(useSelection)} initialExplanation={initialExplanation}
        keyboardAwareParent={keyboardAwareParent}
        word={useSelection && selection ? selection : entry.head}
        onContextLemma={!selection || useSelection || selection === entry.head ? onContextLemma : undefined}
        contextText={contextText}
        contextForm={useSelection ? undefined : contextForm}
        entryFound={true}
        autoLoad
        // Keep the historical one-tap preset follow-up buttons (Inflection /
        // Morphemes / Etymology / Syntax / Synonyms / Examples from Videos)
        // alongside the new free-form input.
        followUpPresets={DEFAULT_AI_FOLLOW_UPS}
        // Same term set the Examples tab's subs search uses — the AI
        // "Examples from Videos" follow-up must find the same videos.
        searchTerms={useSelection && selection ? [selection] : allTerms}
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
      {scope}
      <ExternalSearch term={useSelection && selection ? selection : entry.head} l1Code={effectiveL1} l2Code={l2Code} l2Name={l2Lang.name} />
    </View>
  );

  const children = showDefinitionTab
    ? [wordPanel, examplesPanel, deepseekPanel, externalPanel, corpusPanel, ...(hasInflections ? [inflectionsPanel] : [])]
    : [examplesPanel, deepseekPanel, externalPanel, corpusPanel, ...(hasInflections ? [inflectionsPanel] : [])];

  return (
    <TabbedPanel
      tabs={tabs}
      activeTab={effectiveTab}
      onTabChange={handleTabChange}
      className={embedded ? 'rounded-none border-0 bg-transparent' : undefined}
      contentClassName=""
      fitPopupTabs={embedded}
    >
      {contextPanel ? [contextPanel, ...children] : children}
    </TabbedPanel>
  );
}
