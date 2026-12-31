/**
 * Narrow/tab-based language picker layout (ADR-0017).
 *
 * Used on phones (< 640px) and in dialog/header mode.
 * Two tabs: "I speak" (L1) and "I'm learning" (L2).
 * Tapping L1 auto-advances to L2 tab.
 */

import { ContextHelp } from '@/components/docs/ContextHelp';
import React from 'react';
import { useColorScheme } from 'nativewind';
import { levelBgClass } from '@/lib/level-colors';
import {
  View,
  Text,
  SectionList,
  Keyboard,
  type SectionListData,
} from 'react-native';
import { onAccent, segment, segmentLabel } from '@/components/ui/presentation';
import { Pressable } from '@/components/ui/pressable';
import { Button, buttonTextClass } from '@/components/ui/button';
import { SearchBar } from '@/components/ui/search-bar';
import { X, ArrowRight, FlaskConical } from 'lucide-react-native';
import { useT } from '@/hooks/use-t';
import { ICON_ON_PRIMARY } from '@/lib/theme-colors';
import { e2e } from '@/lib/e2e';
import type {
  LanguageSection,
  UseLanguagePickerReturn,
} from '@langplayer/shared';
import { darkSemantic, lightSemantic, hslToHex, flagEmoji, isExperimentalL2, switcherLevelLabel } from '@langplayer/shared';

// ── Props ─────────────────────────────────────

interface LanguagePickerNarrowProps extends UseLanguagePickerReturn {
  /** Called when user confirms a valid L1+L2 pair. */
  onConfirm: () => void;
  /** Show the welcome title (for onboarding). */
  showTitle?: boolean;
  /** Show close button (for dialog/header). */
  showClose?: boolean;
  /** Called when user dismisses. */
  onDismiss?: () => void;
  /** Platform getName callback (passed through for use in rendering). */
  getName: (code: string) => string;
  /** Resolver for L1 names (self-names). Defaults to getName. */
  getNameL1?: (code: string) => string;
  /** Root container classes. Defaults to `flex-1 bg-background` (fullscreen). */
  containerClassName?: string;
  storedLevels?: Readonly<Record<string, number>>;
  isSwitcher?: boolean;
}

// ── Tab segments ──────────────────────────────

const TABS = ['l1', 'l2'] as const;

// ── Component ─────────────────────────────────

export function LanguagePickerNarrow(props: LanguagePickerNarrowProps) {
  const {
    selectedL1,
    selectedL2,
    searchL1,
    searchL2,
    activeTab,
    useTraditional,
    filteredL1,
    filteredL2,
    setSelectedL1,
    setSelectedL2,
    setSearchL1,
    setSearchL2,
    setActiveTab,
    setUseTraditional,
    onConfirm,
    showTitle,
    showClose,
    onDismiss,
    getName,
    getNameL1,
    containerClassName,
    storedLevels,
    isSwitcher = false,
  } = props;

  const t = useT();
  const dark = useColorScheme().colorScheme === 'dark';
  const palette = dark ? darkSemantic : lightSemantic;
  const accentInk = hslToHex(dark ? palette.background : palette.foreground);

  const isL1 = activeTab === 'l1';
  const search = isL1 ? searchL1 : searchL2;
  const setSearch = isL1 ? setSearchL1 : setSearchL2;
  const sections = isL1 ? filteredL1 : filteredL2;
  const selectedCode = isL1 ? selectedL1 : selectedL2;

  const handleSelect = (code: string) => {
    // The dialog is centered on iPad; tapping a filtered row must reveal the
    // confirmation footer, even when the software keyboard covers it.
    Keyboard.dismiss();
    if (isL1) {
      setSelectedL1(code);
    } else {
      setSelectedL2(code);
    }
  };

  // ── Render helpers ──

  const renderLanguageItem = ({ item }: { item: string }) => {
    const isSelected = item === selectedCode;
    const level = isL1 ? undefined : storedLevels?.[item];
    const accentBg = isL1 ? 'bg-primary' : 'bg-accent';
    const accentText = isL1 ? 'text-primary-foreground' : onAccent;
    const resolveName = (code: string) => (isL1 ? getNameL1 ?? getName : getName)(code);

    return (
      <Pressable
        className={`border rounded-lg px-3 py-2 flex-row items-center justify-between ${isSwitcher ? 'min-h-11 mb-1' : 'mb-1.5'} ${
          isSelected
            ? `${accentBg} border-foreground active:opacity-90`
            : isSwitcher ? 'border-transparent active:bg-muted' : 'border-border bg-card active:bg-muted'
        }`}
        onPress={() => handleSelect(item)}
        style={{ direction: 'ltr' }}
        accessibilityRole="button"
        accessibilityState={{ selected: isSelected }}
        accessibilityLabel={[
          resolveName(item),
          !isL1 && isExperimentalL2(item) ? t('label.experimental') : undefined,
          level !== undefined ? t('label.level') + ': ' + switcherLevelLabel(level, item) : undefined,
          item.toUpperCase(),
        ].filter(Boolean).join(', ')}
      >
        {!isL1 && (
          <Text className="mr-2 text-base leading-6">{flagEmoji(item)}</Text>
        )}
        <Text
          style={{ writingDirection: 'auto', textAlign: 'left' }}
          className={`text-sm flex-1 flex-shrink mr-2 ${isSelected ? accentText : 'text-foreground'}`}
        >
          {resolveName(item)}
        </Text>
        {!isL1 && isExperimentalL2(item) && (
          <View className="mr-2 shrink-0" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <FlaskConical size={14} color={isSelected ? accentInk : hslToHex(palette.mutedForeground)} />
          </View>
        )}
        {level !== undefined && (
          <View className={levelBgClass(level) + ' shrink-0 rounded px-1.5 py-0.5 mr-2'}>
            <Text className="text-xs font-semibold text-primary-foreground"
              accessibilityLabel={t('label.level') + ': ' + switcherLevelLabel(level, item)}>
              {switcherLevelLabel(level, item)}
            </Text>
          </View>
        )}
        <Text
          style={{ writingDirection: 'ltr', textAlign: 'right' }}
          className={`text-xs shrink-0 ${isSelected ? accentText : 'text-muted-foreground'}`}
        >
          {item.toUpperCase()}
        </Text>
      </Pressable>
    );
  };

  const renderSectionHeader = ({
    section,
  }: {
    section: SectionListData<string, LanguageSection>;
  }) => {
    if (!section.title || isL1) return <View className="h-2" />;
    return (
      <Text className="text-xs font-semibold uppercase tracking-wider text-muted-foreground px-1 mb-2 mt-1">
        {section.title}
      </Text>
    );
  };

  // ── Render ──

  return (
    <View className={containerClassName ?? 'flex-1 bg-background'}>
      {/* Header */}
      {showTitle && (
        <View className="px-6 pt-6 pb-2">
          <View className="flex-row items-center">
            <Text className="flex-1 text-2xl font-bold text-foreground">{t('title.welcome')}</Text>
            <ContextHelp article="general/language-switcher" />
          </View>
          <Text className="text-base text-muted-foreground mt-1">
            {t('msg.choose_languages')}
          </Text>
        </View>
      )}

      {showClose && (
        <View className={isSwitcher ? "flex-row justify-end" : "flex-row justify-end px-4 pt-2"}>
          <ContextHelp article="general/language-switcher" />
          <Button onPress={onDismiss} accessibilityLabel={t('action.close')} variant="ghost" size="icon" className="h-11 w-11">
            <X size={20} color={hslToHex(palette.mutedForeground)} />
          </Button>
        </View>
      )}

      {/* Tab bar */}
      <View className={isSwitcher ? "pb-3" : "px-6 pt-2 pb-2"}>
        <View className="flex-row rounded-lg border border-border bg-muted p-0.5">
          {TABS.map((tab) => (
            <Pressable
              key={tab}
              accessibilityRole="button"
              accessibilityState={{ selected: activeTab === tab }}
              onPress={() => { Keyboard.dismiss(); setActiveTab(tab); }}
              className={`min-h-11 flex-1 items-center justify-center rounded-md px-2 py-1.5 ${segment(activeTab === tab)}`}
              {...e2e(`picker-${tab}-tab`)}
            >
              <Text className={`text-center text-sm ${segmentLabel(activeTab === tab)}`}>
                {tab === 'l1' ? t('title.i_speak') : t('title.i_learning')}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      {/* Bordered panel: search + language list */}
      <View className={`shrink mb-3 rounded-xl border border-border bg-card ${isSwitcher ? '' : 'mx-6'}`}>
        {/* Search */}
        {!isL1 && (
          <View className="px-3 pt-3 pb-1">
            <SearchBar
              value={search}
              onChangeText={setSearch}
              onSubmit={() => Keyboard.dismiss()}
              placeholder={t('placeholder.search_languages')}
              inputProps={{ autoFocus: false, ...e2e('picker-search-input') }}
            />
          </View>
        )}

        {/* Only the list yields space to the footer, including the Chinese script row. */}
        <SectionList
          className="px-3 pb-3 h-96 shrink"
          sections={sections}
          keyExtractor={(item) => item}
          renderItem={renderLanguageItem}
          extraData={storedLevels}
          renderSectionHeader={renderSectionHeader}
          stickySectionHeadersEnabled={false}
          keyboardShouldPersistTaps="handled"
        />
      </View>

      {/* Bottom actions — always visible; no card wrapper in the switcher. */}
      <View className={isSwitcher ? "" : "mx-6 mb-4 rounded-xl border border-border bg-card px-4 py-3"}>
        {/* Script toggle for Chinese */}
        {selectedL2 === 'zh' && (
          <View className="mb-2 flex-row rounded-lg border border-border bg-muted p-0.5">
            {[false, true].map(traditional => (
              <Pressable
                key={String(traditional)}
                accessibilityRole="button"
                accessibilityState={{ selected: useTraditional === traditional }}
                onPress={() => setUseTraditional(traditional)}
                className={`flex-1 min-h-11 items-center justify-center rounded-md px-3 py-1 ${segment(useTraditional === traditional)}`}
              >
                <Text className={`text-center text-xs ${segmentLabel(useTraditional === traditional)}`}>
                  {t(traditional ? 'setting.traditional' : 'setting.simplified')}
                </Text>
              </Pressable>
            ))}
          </View>
        )}

        {/* Bottom action: Next (L1) or Start Learning (L2) */}
        <View className="flex-row flex-wrap items-center justify-end">
          {activeTab === 'l1' && (
            <Button
              onPress={() => setActiveTab('l2')}
              variant="default"
              className={isSwitcher ? "w-full h-auto min-h-12 py-3" : undefined}
              {...e2e('picker-next-button')}
            >
              <Text className={buttonTextClass('default') + (isSwitcher ? ' text-base text-center flex-shrink' : '')}>
                {t('action.next')}
              </Text>
              <ArrowRight size={16} color={ICON_ON_PRIMARY} />
            </Button>
          )}

          {activeTab === 'l2' && selectedL2 && (
            <Pressable
              onPress={onConfirm}
              className={`bg-accent active:opacity-90 px-4 rounded-lg flex-row flex-wrap items-center gap-1.5 max-w-full ${isSwitcher ? "w-full min-h-12 justify-center py-3" : "py-2"}`}
              {...e2e('picker-confirm-button')}
            >
              <Text className={`${onAccent} font-bold flex-shrink ${isSwitcher ? "text-base text-center" : "text-sm"}`}>
                {t('action.start_learning_lang', { name: getName(selectedL2) })}
              </Text>
              <ArrowRight size={16} color={accentInk} />
            </Pressable>
          )}
        </View>
      </View>
    </View>
  );
}
