import { ContextHelp } from '@/components/docs/ContextHelp';
import { settingsHelp } from '@langplayer/shared';
import React, { useEffect, useRef, useState } from 'react';
import { View, Text, useWindowDimensions } from 'react-native';
import { ArrowLeft, ArrowRight, X } from 'lucide-react-native';
import * as Dialog from '@/components/ui/dialog';
import { useDismissal } from '@/hooks/use-ui-motion';
import { Pressable } from '@/components/ui/pressable';
import { useLanguage } from '@/contexts/LanguageContext';
import { usePalette } from '@/hooks/use-palette';
import { MD_BREAKPOINT } from '@/lib/constants';
import { useT } from '@/hooks/use-t';
import { useSettingsContext } from '@/contexts/SettingsContext';
import { settingsLogger } from '@/lib/logger';
import { SettingsList } from '@/components/settings/SettingsList';
import { SettingsDetail } from '@/components/settings/SettingsDetail';
import {
  SETTINGS_TITLE_KEYS,
  type SettingsCategory,
} from '@/components/settings/settings-categories';

/**
 * Settings as a modal (ADR-0042).
 *
 * - narrow (< 768): bottom sheet, like the popup dictionary — list first, then
 *   the category's detail with a back control.
 * - wide (>= 768): large centered dialog, like the subs-search playback modal —
 *   category list + search at the leading edge, then the detail pane.
 *
 * The route screens (`/settings/<category>`) render this same dialog, so a deep
 * link opens it on that category; the list/detail switch never navigates.
 */
export function SettingsDialog({
  open,
  onOpenChange,
  initialCategory = null,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialCategory?: SettingsCategory | null;
}) {
  const t = useT();
  const { l1Lang } = useLanguage();
  const colors = usePalette();
  const Back = l1Lang.direction === 'rtl' ? ArrowRight : ArrowLeft;
  const { width } = useWindowDimensions();
  const isMd = width >= MD_BREAKPOINT;
  const dismissal = useDismissal(open, () => onOpenChange(false));
  const { settings, offlineMode } = useSettingsContext();
  const [selected, setSelected] = useState<SettingsCategory | null>(initialCategory);

  // Every open starts from a known pane: the deep-linked category, else
  // Display on wide (sidebar visible, web parity) or the list on narrow.
  useEffect(() => {
    if (!open) return;
    setSelected(initialCategory ?? (isMd ? 'display' : null));
    settingsLogger.log(`settings dialog opened category=${initialCategory ?? (isMd ? 'display' : 'list')} wide=${isMd}`);
  }, [open, initialCategory, isMd]);

  // "Settings saved" confirmation, debounced so a slider drag shows one pill.
  const [savedVisible, setSavedVisible] = useState(false);
  const previous = useRef({ open, settings, offlineMode });
  useEffect(() => {
    const before = previous.current;
    const editedWhileOpen = open && before.open &&
      (before.settings !== settings || before.offlineMode !== offlineMode);
    previous.current = { open, settings, offlineMode };
    setSavedVisible(false);
    if (!editedWhileOpen) return;
    let hide: ReturnType<typeof setTimeout> | undefined;
    const show = setTimeout(() => {
      setSavedVisible(true);
      hide = setTimeout(() => setSavedVisible(false), 2000);
    }, 1200);
    return () => {
      clearTimeout(show);
      clearTimeout(hide);
    };
  }, [open, settings, offlineMode]);

  const selectCategory = (key: SettingsCategory) => {
    setSelected(key);
    settingsLogger.log(`settings dialog category=${key}`);
  };

  const header = (onBack?: () => void) => (
    <View className="flex-row shrink-0 items-center gap-2 border-b border-border bg-card px-4 py-2"
      testID="settings-pane-header">
      {onBack && (
        <Pressable onPress={onBack} accessibilityRole="button" accessibilityLabel={t('action.back')}
          className="h-11 w-11 items-center justify-center rounded-full">
          <Back size={20} color={colors.mutedForeground} />
        </Pressable>
      )}
      <View className="flex-1 items-start">
        <Text accessibilityRole="header" numberOfLines={1} className="text-xl font-semibold text-foreground">
          {t(selected ? SETTINGS_TITLE_KEYS[selected] : 'title.settings')}
        </Text>
      </View>
      {savedVisible && (
        <View pointerEvents="none" className="max-w-[45%] rounded-full bg-highlight/50 px-2 py-1">
          <Text accessibilityLiveRegion="polite" numberOfLines={2} className="text-xs font-semibold text-highlight-foreground">
            ✓ {t('msg.settings_saved')}
          </Text>
        </View>
      )}
      <ContextHelp article={settingsHelp(selected)} />
      <CloseButton />
    </View>
  );

  const pane = isMd ? (
    <View style={{ direction: l1Lang.direction }} className="min-h-0 flex-1 flex-row">
      <View style={{ width: 280 }} className="border-e border-border">
        <SettingsList selectedKey={selected} onSelect={selectCategory} />
      </View>
      <View className="min-h-0 flex-1">
        {header()}
        <View key={selected} className="min-h-0 flex-1 overflow-hidden">
          <SettingsDetail category={selected} />
        </View>
      </View>
    </View>
  ) : (
    <View style={{ direction: l1Lang.direction }} className="min-h-0 flex-1">
      {header(selected ? () => setSelected(null) : undefined)}
      <View key={selected ?? 'list'} className="min-h-0 flex-1 overflow-hidden">
        {selected ? <SettingsDetail category={selected} />
          : <SettingsList selectedKey={null} onSelect={selectCategory} showTitle={false} />}
      </View>
    </View>
  );

  return (
    <Dialog.Root open={open} onOpenChange={next => next ? onOpenChange(true) : dismissal.dismiss()}>
      <Dialog.Portal dismissal={dismissal}>
        {isMd ? (
          <Dialog.Content
            containerClassName="px-4"
            className="h-[85%] w-full max-w-5xl gap-0 overflow-hidden rounded-2xl border border-border bg-background p-0"
          >
            <Dialog.Title className="sr-only">{t('title.settings')}</Dialog.Title>
            {pane}
          </Dialog.Content>
        ) : (
          <Dialog.SheetContent className="h-[85%] overflow-hidden px-0 pt-0">
            <Dialog.Title className="sr-only">{t('title.settings')}</Dialog.Title>
            {pane}
          </Dialog.SheetContent>
        )}
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/**
 * Close belongs to the non-scrolling settings header in every layout.
 */
function CloseButton() {
  const t = useT();
  const colors = usePalette();
  return (
    <Dialog.Close
      accessibilityRole="button"
      accessibilityLabel={t('action.close')}
      className="h-11 w-11 shrink-0 items-center justify-center rounded-full bg-muted"
    >
      <X size={18} color={colors.mutedForeground} />
    </Dialog.Close>
  );
}
