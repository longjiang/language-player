import { LevelFilter } from '@/components/video/LevelFilter';
import { useLanguage } from '@/contexts/LanguageContext';
import { panel, cardFeedback, segment, segmentLabel } from '@/components/ui/presentation';
import { cn } from '@/lib/utils';
import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { Moon, Plus, RotateCcw, Sun } from 'lucide-react-native';
import { previewVars } from './preview-vars';
import { useT } from '@/hooks/use-t';
import { Button, buttonTextClass } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Pressable } from '@/components/ui/pressable';
import { SearchBar } from '@/components/ui/search-bar';
import * as Switch from '@/components/ui/switch';
import { TabbedPanel } from '@/components/TabbedPanel';
import { NoteBadge } from '@/components/note-popup';
import {
  type ExplorePillSelection,
  type VisualTheme,
  semanticColorsForMobile,
  DESIGN_WORKBENCH_BUTTON_SIZES,
  DESIGN_WORKBENCH_BUTTON_VARIANTS,
} from '@langplayer/shared';
import {
  levelBgClass,
  levelSubtleBgClass,
  levelSubtleTextClass,
} from '@/lib/level-colors';
import { ICON_ON_PRIMARY } from '@/lib/theme-colors';

const palettes = { light: semanticColorsForMobile('light'), dark: semanticColorsForMobile('dark') };

function ThemePreview({ theme }: { theme: VisualTheme }) {
  const t = useT();
  const { l2Lang } = useLanguage();
  const [level, setLevel] = useState<ExplorePillSelection>(0);
  const [exclude, setExclude] = useState(false);
  const [query, setQuery] = useState('');
  const Icon = theme === 'dark' ? Moon : Sun;
  const colors = palettes[theme];
  const exclusion = t('filter.exclude_music_and_entertainment');

  return (
    <View testID={'design-preview-' + theme} style={previewVars[theme]}
      className="min-w-0 grow shrink basis-80 gap-3 rounded-2xl border border-border bg-background p-3">
      <View className="flex-row items-center gap-2">
        <Icon size={20} color={colors.highlightForeground} />
        <Text accessibilityRole="header" className="text-base font-semibold text-foreground">
          {t(theme === 'dark' ? 'setting.dark' : 'setting.light')}
        </Text>
      </View>
      <View className="gap-3 rounded-xl border border-border bg-card py-4">
        <View className="px-4">
          <SearchBar placeholder={t('placeholder.search')} value={query} onChangeText={setQuery}
            mutedColor={colors.mutedForeground} inputProps={{ keyboardAppearance: theme }}
            className={theme === 'dark' ? 'bg-background dark:bg-background' : 'bg-card dark:bg-card'} />
        </View>
        <LevelFilter l2Code={l2Lang.code} selection={level} onChange={setLevel} />
        <View className="mx-4 flex-row flex-wrap items-center gap-3 border-t border-border pt-3">
          <View className="min-h-11 grow basis-40 flex-row items-center gap-3">
            <Switch.Root checked={exclude} onCheckedChange={setExclude} accessibilityLabel={exclusion} />
            <Text className="shrink text-sm text-foreground">{exclusion}</Text>
          </View>
          <Button className="min-h-11 flex-row gap-2" onPress={() => {
            setQuery('');
            setLevel(0);
            setExclude(false);
          }}>
            <RotateCcw size={16} color={ICON_ON_PRIMARY} />
            <Text className={buttonTextClass('default')}>{t('action.reset')}</Text>
          </Button>
        </View>
      </View>
    </View>
  );
}

/** Controls section: the app's existing mobile primitives in their states. */
export function ControlsSection() {
  const t = useT();
  const sample = t('label.sample');
  const [step, setStep] = useState(0);
  const [checked, setChecked] = useState(true);
  const [search, setSearch] = useState('');

  return (
    <View>
      <Text className="self-start text-xl font-bold text-foreground">{t('label.controls')}</Text>
      <View className="my-4 flex-row flex-wrap gap-4">
        <ThemePreview theme="light" />
        <ThemePreview theme="dark" />
      </View>
      <View className={cn(panel, 'gap-6 p-4')}>
        <View>
          <Text className="text-sm font-semibold text-foreground">
            {t('label.buttons')}
          </Text>
          <View className="mt-2 flex-row flex-wrap items-center gap-2">
            {DESIGN_WORKBENCH_BUTTON_VARIANTS.map((variant) => (
              <Button key={variant} variant={variant}>
                <Text className={buttonTextClass(variant)}>{sample}</Text>
              </Button>
            ))}
            <Button disabled>
              <Text className={buttonTextClass('default')}>{sample}</Text>
            </Button>
            {DESIGN_WORKBENCH_BUTTON_SIZES.map((size) =>
              size === 'icon' ? (
                <Button key={size} size="icon" accessibilityLabel={sample}>
                  <Plus size={16} color={ICON_ON_PRIMARY} />
                </Button>
              ) : (
                <Button key={size} size={size}>
                  <Text className={buttonTextClass('default', size)}>
                    {sample}
                  </Text>
                </Button>
              ),
            )}
          </View>
        </View>

        <View className="gap-3">
          <Pressable accessibilityRole="button" className={cn(panel, cardFeedback, 'p-4')}>
            <Text className="font-semibold text-foreground">{sample}</Text>
            <Text className="text-sm text-muted-foreground">{t('label.controls')}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" className="min-h-11 items-center justify-center rounded-lg border border-muted-foreground/80 px-4 active:bg-muted">
            <Text className="text-sm font-semibold text-highlight-foreground">{sample}</Text>
          </Pressable>
        </View>

        <View>
          <Text className="text-sm font-semibold text-foreground">
            {t('label.inputs')}
          </Text>
          <View className="mt-2 gap-2">
            <Input placeholder={sample} />
            <Input placeholder={sample} editable={false} />
            <SearchBar placeholder={t('placeholder.search')} value={search} onChangeText={setSearch} />
            <SearchBar placeholder={t('placeholder.search')} value="" onChangeText={() => {}} inputProps={{ editable: false }} />
          </View>
        </View>

        <View>
          <Text className="text-sm font-semibold text-foreground">
            {t('label.tabs')}
          </Text>
          <View className="mt-2 flex-row rounded-lg bg-muted p-1">
            {[t('title.i_speak'), t('title.i_learning')].map((label, index) => (
              <Pressable key={index} accessibilityRole="button" accessibilityState={{ selected: step === index }}
                className={cn('min-h-11 flex-1 items-center justify-center rounded-md px-2', segment(step === index))}
                onPress={() => setStep(index)}>
                <Text className={cn('text-center text-sm', segmentLabel(step === index))}>{label}</Text>
              </Pressable>
            ))}
          </View>
          <TabbedPanel
            tabs={[
              { key: 'notes', label: t('label.notes') },
              { key: 'sample', label: sample },
            ]}
            defaultTab="notes"
            className="mt-2"
            contentClassName="p-2"
          >
            <Text className="text-sm text-foreground">{sample}</Text>
            <Text className="text-sm text-foreground">{sample}</Text>
          </TabbedPanel>
        </View>

        <View>
          <Text className="text-sm font-semibold text-foreground">
            {t('label.badges')}
          </Text>
          <View className="mt-2 flex-row flex-wrap items-center gap-3">
            <NoteBadge id={1} onPress={() => {}} />
            <NoteBadge id={2} onPress={() => {}} muted />
            <View className={`rounded px-1.5 py-0.5 ${levelBgClass(4)}`}>
              <Text className="text-xs font-bold text-primary-foreground">
                4
              </Text>
            </View>
            <View className={`rounded-full px-3 py-1 ${levelSubtleBgClass(4)}`}>
              <Text className={`text-xs font-medium ${levelSubtleTextClass(4)}`}>
                4
              </Text>
            </View>
            <View className={`rounded-full px-3.5 py-1.5 ${levelBgClass(4)}`}>
              <Text className="text-sm font-medium text-primary-foreground">
                4
              </Text>
            </View>
          </View>
        </View>

        <View>
          <Text className="text-sm font-semibold text-foreground">
            {t('label.sample')}
          </Text>
          <View className="mt-2 flex-row flex-wrap items-center gap-4">
            <View className="flex-row items-center gap-2">
              <Switch.Root checked={checked} onCheckedChange={setChecked} accessibilityLabel={sample} />
              <Text className="text-sm text-foreground">{sample}</Text>
            </View>
            <View className="flex-row items-center gap-2">
              <Switch.Root
                checked
                onCheckedChange={() => {}}
                disabled
                accessibilityLabel={sample}
              />
              <Text className="text-sm text-foreground">{sample}</Text>
            </View>
            <View className="flex-row items-center gap-2">
              <Switch.Root
                checked={false}
                onCheckedChange={() => {}}
                disabled
                accessibilityLabel={sample}
              />
              <Text className="text-sm text-foreground">{sample}</Text>
            </View>
          </View>
        </View>
      </View>
    </View>
  );
}
