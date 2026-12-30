import { LevelFilter } from '@/components/video/LevelFilter';
import { useLanguage } from '@/contexts/LanguageContext';
import { panel, cardFeedback } from '@/components/ui/presentation';
import { cn } from '@/lib/utils';
import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { Plus } from 'lucide-react-native';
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
  DESIGN_WORKBENCH_BUTTON_SIZES,
  DESIGN_WORKBENCH_BUTTON_VARIANTS,
} from '@langplayer/shared';
import {
  levelBgClass,
  levelSubtleBgClass,
  levelSubtleTextClass,
} from '@/lib/level-colors';
import { ICON_ON_PRIMARY } from '@/lib/theme-colors';

/** Controls section: the app's existing mobile primitives in their states. */
export function ControlsSection() {
  const t = useT();
  const sample = t('label.sample');
  const { l2Lang } = useLanguage();
  const [level, setLevel] = useState<ExplorePillSelection>(0);
  const [checked, setChecked] = useState(true);
  const [search, setSearch] = useState('');

  return (
    <View>
      <Text className="text-xl font-semibold text-foreground">
        {t('label.controls')}
      </Text>
      <View className="mt-4 gap-6">
        <View className={cn(panel, "gap-3 py-4")}>
          <View className="flex-row items-center justify-between gap-2 px-4">
            <Text className="shrink font-semibold text-foreground">{sample}</Text>
            <Switch.Root checked={checked} onCheckedChange={setChecked} accessibilityLabel={sample} />
          </View>
          <View className="px-4">
            <SearchBar placeholder={t('placeholder.search')} value={search} onChangeText={setSearch} />
          </View>
          <LevelFilter l2Code={l2Lang.code} selection={level} onChange={setLevel} />
          <Button variant="outline" className="mx-4 self-start" onPress={() => {
            setSearch('');
            setLevel(0);
            setChecked(true);
          }}>
            <Text className={buttonTextClass('outline')}>{t('action.reset')}</Text>
          </Button>
        </View>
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
          <Pressable accessibilityRole="button" className="min-h-11 items-center justify-center rounded-lg border border-border px-4 active:bg-muted">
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
            <SearchBar placeholder={t('placeholder.search')} value={sample} onChangeText={() => {}} inputProps={{ editable: false }} />
          </View>
        </View>

        <View>
          <Text className="text-sm font-semibold text-foreground">
            {t('label.tabs')}
          </Text>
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
