import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { useT } from '@/hooks/use-t';
import { Button, buttonTextClass, type ButtonVariant } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import * as Switch from '@/components/ui/switch';
import { TabbedPanel } from '@/components/TabbedPanel';
import { NoteBadge } from '@/components/note-popup';
import { levelBadgeStyle } from '@/lib/level-colors';
import { PLACEHOLDER_COLOR } from '@/lib/theme-colors';

const BUTTON_VARIANTS: ButtonVariant[] = [
  'default',
  'destructive',
  'outline',
  'secondary',
  'ghost',
  'link',
];

/** Controls section: the app's existing mobile primitives in their states. */
export function ControlsSection() {
  const t = useT();
  const sample = t('label.sample');
  const [checked, setChecked] = useState(true);

  return (
    <View>
      <Text className="text-xl font-semibold text-foreground">
        {t('label.controls')}
      </Text>
      <View className="mt-4 gap-6">
        <View>
          <Text className="text-sm font-semibold text-foreground">
            {t('label.buttons')}
          </Text>
          <View className="mt-2 flex-row flex-wrap items-center gap-2">
            {BUTTON_VARIANTS.map((variant) => (
              <Button key={variant} variant={variant}>
                <Text className={buttonTextClass(variant)}>{sample}</Text>
              </Button>
            ))}
            <Button disabled>
              <Text className={buttonTextClass('default')}>{sample}</Text>
            </Button>
          </View>
        </View>

        <View>
          <Text className="text-sm font-semibold text-foreground">
            {t('label.inputs')}
          </Text>
          <View className="mt-2 gap-2">
            <Input
              placeholder={t('placeholder.search')}
              placeholderTextColor={PLACEHOLDER_COLOR}
            />
            <Input
              placeholder={t('placeholder.search')}
              placeholderTextColor={PLACEHOLDER_COLOR}
              editable={false}
            />
          </View>
        </View>

        <View>
          <Text className="text-sm font-semibold text-foreground">
            {t('label.tabs')}
          </Text>
          <View className="mt-2 rounded-md border border-border">
            <TabbedPanel
              tabs={[
                { key: 'notes', label: t('label.notes') },
                { key: 'sample', label: sample },
              ]}
              defaultTab="notes"
              contentClassName="p-2"
            >
              <Text className="text-sm text-foreground">{sample}</Text>
              <Text className="text-sm text-foreground">{sample}</Text>
            </TabbedPanel>
          </View>
        </View>

        <View>
          <Text className="text-sm font-semibold text-foreground">
            {t('label.badges')}
          </Text>
          <View className="mt-2 flex-row flex-wrap items-center gap-3">
            <NoteBadge id={1} onPress={() => {}} />
            <NoteBadge id={2} onPress={() => {}} muted />
            <View
              style={levelBadgeStyle(4)}
              className="rounded px-1.5 py-0.5"
            >
              <Text className="text-xs font-bold text-primary-foreground">
                4
              </Text>
            </View>
            <View
              style={levelBadgeStyle(4)}
              className="rounded-full px-3 py-1"
            >
              <Text className="text-sm font-bold text-white">4</Text>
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
                checked={checked}
                onCheckedChange={setChecked}
                accessibilityLabel={sample}
              />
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
