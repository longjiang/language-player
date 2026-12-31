/**
 * Wide/bi-panel language picker layout (ADR-0017).
 *
 * Used on iPad/wide screens (≥ 640px) in fullscreen mode.
 * Two columns side-by-side: L1 panel (left) and L2 panel (right).
 * Summary bar at bottom with script toggle and confirm button.
 */

import { ContextHelp } from '@/components/docs/ContextHelp';
import React from 'react';
import { useColorScheme } from 'nativewind';
import {
  View,
  Text,
  FlatList,
  Keyboard,
} from 'react-native';
import { onAccent, segment, segmentLabel } from '@/components/ui/presentation';
import { Pressable } from '@/components/ui/pressable';
import { Button, buttonTextClass } from '@/components/ui/button';
import { SearchBar } from '@/components/ui/search-bar';
import { ArrowRight, FlaskConical } from 'lucide-react-native';
import { useT } from '@/hooks/use-t';
import { ICON_ON_PRIMARY } from '@/lib/theme-colors';
import type {
  LanguageSection,
  UseLanguagePickerReturn,
} from '@langplayer/shared';
import { darkSemantic, lightSemantic, hslToHex, flagEmoji, isExperimentalL2 } from '@langplayer/shared';

// ── Props ─────────────────────────────────────

interface LanguagePickerWideProps extends UseLanguagePickerReturn {
  /** Called when user confirms a valid L1+L2 pair. */
  onConfirm: () => void;
  /** Show the welcome title (for onboarding). */
  showTitle?: boolean;
  /** Platform getName callback. */
  getName: (code: string) => string;
  /** Resolver for L1 names (self-names). */
  getNameL1: (code: string) => string;
}

interface LanguagePanelProps {
  title: string;
  search: string;
  onSearchChange: (q: string) => void;
  sections: LanguageSection[];
  selectedCode: string | null;
  onSelect: (code: string) => void;
  accentColor: 'primary' | 'accent';
  getName: (code: string) => string;
  /** Show the search field. L1 panel hides it. */
  showSearch?: boolean;
}

// ── Panel sub-component ───────────────────────

function LanguagePanel({
  title,
  search,
  onSearchChange,
  sections,
  selectedCode,
  onSelect,
  accentColor,
  getName,
  showSearch = true,
}: LanguagePanelProps) {
  const t = useT();
  const dark = useColorScheme().colorScheme === 'dark';
  const palette = dark ? darkSemantic : lightSemantic;
  const accentInk = hslToHex(dark ? palette.background : palette.foreground);
  const allItems = sections.reduce<string[]>((acc, s) => {
    acc.push(...s.data);
    return acc;
  }, []);

  return (
    <View className="flex-1">
      {/* Panel title */}
      <View className="flex-row items-center gap-2 mb-3">
        <View
          className={`w-2 h-2 rounded-full ${
            accentColor === 'primary' ? 'bg-primary' : 'bg-accent'
          }`}
        />
        <Text className="text-lg font-bold text-foreground">{title}</Text>
      </View>

      {/* Search */}
      {showSearch && (
        <View className="mb-3">
          <SearchBar
            value={search}
            onChangeText={onSearchChange}
            onSubmit={() => Keyboard.dismiss()}
            placeholder={t('placeholder.search_languages')}
          />
        </View>
      )}

      {/* Language list */}
      <FlatList
        data={allItems}
        keyExtractor={(item) => item}
        className="h-80"
        renderItem={({ item }) => {
          const isSelected = item === selectedCode;
          const isL1 = accentColor === 'primary';

          return (
            <Pressable
              className={`border rounded-lg px-3 py-2.5 mb-1.5 flex-row items-center justify-between ${
                isSelected
                  ? isL1
                    ? 'bg-primary border-foreground active:opacity-90'
                    : 'bg-accent border-foreground active:opacity-90'
                  : 'bg-card border-border active:bg-muted'
              }`}
              onPress={() => { Keyboard.dismiss(); onSelect(item); }}
              style={{ direction: 'ltr' }}
              accessibilityRole="button"
              accessibilityState={{ selected: isSelected }}
              accessibilityLabel={[
                getName(item),
                !isL1 && isExperimentalL2(item) ? t('label.experimental') : undefined,
                item.toUpperCase(),
              ].filter(Boolean).join(', ')}
            >
              {!isL1 && (
                <Text className="mr-2 text-base leading-6">{flagEmoji(item)}</Text>
              )}
              <Text
                style={{ writingDirection: 'auto', textAlign: 'left' }}
                className={`text-sm flex-1 flex-shrink mr-2 ${
                  isSelected ? (isL1 ? 'text-primary-foreground' : onAccent) : 'text-foreground'
                }`}
              >
                {getName(item)}
              </Text>
              {!isL1 && isExperimentalL2(item) && (
                <View className="mr-2 shrink-0" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                  <FlaskConical size={14} color={isSelected ? accentInk : hslToHex(palette.mutedForeground)} />
                </View>
              )}
              <Text
                style={{ writingDirection: 'ltr', textAlign: 'right' }}
                className={`text-xs shrink-0 ${
                  isSelected
                    ? (isL1 ? 'text-primary-foreground' : onAccent)
                    : 'text-muted-foreground'
                }`}
              >
                {item.toUpperCase()}
              </Text>
            </Pressable>
          );
        }}
        keyboardShouldPersistTaps="handled"
      />
    </View>
  );
}

// ── Component ─────────────────────────────────

export function LanguagePickerWide(props: LanguagePickerWideProps) {
  const {
    selectedL1,
    selectedL2,
    searchL1,
    searchL2,
    useTraditional,
    filteredL1,
    filteredL2,
    setSelectedL1,
    setSelectedL2,
    setSearchL1,
    setSearchL2,
    setUseTraditional,
    onConfirm,
    showTitle,
    getName,
    getNameL1,
  } = props;

  const t = useT();

  return (
    <View className="flex-1 bg-background">
      {/* Header */}
      {showTitle && (
        <View className="px-8 pt-6 pb-4">
          <View className="flex-row items-center">
            <Text className="flex-1 text-3xl font-bold text-foreground text-center">{t('title.welcome')}</Text>
            <ContextHelp article="general/language-switcher" />
          </View>
          <Text className="text-base text-muted-foreground text-center mt-2">
            {t('msg.choose_languages')}
          </Text>
        </View>
      )}

      {/* Bordered panel: two-column layout */}
      <View className="mx-8 mb-3 flex-1 rounded-xl border border-border bg-card p-4">
        <View className="flex-1 flex-row gap-4">
          {/* L1 panel */}
          <LanguagePanel
            title={t('title.i_speak')}
            search={searchL1}
            onSearchChange={setSearchL1}
            sections={filteredL1}
            selectedCode={selectedL1}
            onSelect={setSelectedL1}
            accentColor="primary"
            showSearch={false}
            getName={getNameL1}
          />

          {/* L2 panel */}
          <LanguagePanel
            title={t('title.i_learning')}
            search={searchL2}
            onSearchChange={setSearchL2}
            sections={filteredL2}
            selectedCode={selectedL2}
            onSelect={setSelectedL2}
            accentColor="accent"
            getName={getName}
          />
        </View>
      </View>

      {/* Summary bar (bordered panel) */}
      {(selectedL1 || selectedL2) && (
        <View className="mx-8 mb-4 rounded-xl border border-border bg-card px-4 py-3 flex-row flex-wrap items-center justify-center gap-3">
          {/* Script toggle for Chinese */}
          {selectedL2 === 'zh' && (
            <View className="flex-row rounded-lg border border-border bg-muted p-0.5">
              {[false, true].map(traditional => (
                <Pressable
                  key={String(traditional)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: useTraditional === traditional }}
                  onPress={() => setUseTraditional(traditional)}
                  className={`min-h-11 items-center justify-center rounded-md px-3 py-1 ${segment(useTraditional === traditional)}`}
                >
                  <Text className={`text-center text-xs ${segmentLabel(useTraditional === traditional)}`}>
                    {t(traditional ? 'setting.traditional' : 'setting.simplified')}
                  </Text>
                </Pressable>
              ))}
            </View>
          )}

          {/* Bottom action: Next (no L2 yet) or Start Learning */}
          {!selectedL2 ? (
            <Button
              disabled
              variant="default"
              className="ml-2"
            >
              <Text className={buttonTextClass('default')}>
                {t('action.next')}
              </Text>
              <ArrowRight size={16} color={ICON_ON_PRIMARY} />
            </Button>
          ) : (
            <Button
              onPress={onConfirm}
              variant="default"
              className="ml-2"
            >
              <Text className={buttonTextClass('default')}>
                {t('action.start_learning_lang', { name: getName(selectedL2) })}
              </Text>
              <ArrowRight size={16} color={ICON_ON_PRIMARY} />
            </Button>
          )}
        </View>
      )}
    </View>
  );
}
