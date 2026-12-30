import { segment, segmentLabel } from '@/components/ui/presentation';
import React, { useMemo, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import { ICON_MUTED } from '@/lib/theme-colors';
import { baseCode } from '@langplayer/utils';
import {
  LEARNING_PATH_SCALES,
  learningPathStops,
  supportsHskScale,
  type LearningPathScale,
} from '@langplayer/shared';
import { useLanguage } from '@/contexts/LanguageContext';
import { useT } from '@/hooks/use-t';
import { useProgress } from '@/hooks/use-progress';
import { Pressable } from '@/components/ui/pressable';
import { PageContainer } from '@/components/layout/PageContainer';
import { LearningPathRouteMap } from '@/components/learning-path/LearningPathRouteMap';
import { useStudySummary } from '@/hooks/use-study-summary';
import { StudySummaryCue } from '@/components/study-time/summary-content';
import { MethodologyNote } from '@/components/learning-path/MethodologyNote';

/**
 * Study → Learning Path (SPEC-129), mobile.
 *
 * Same shared stops, hours and labels as web; the only platform differences are
 * the chrome, the local scale state (a native screen has no shareable query
 * string) and the Animated pulse with a reduced-motion fallback.
 */
export default function LearningPathScreen() {
  const { l1Lang, l2Lang } = useLanguage();
  const t = useT();
  const router = useRouter();
  const l2 = baseCode(l2Lang.code);
  const { level, loaded } = useProgress(l2);
  const [scale, setScale] = useState<LearningPathScale>('2025');
  const showScale = supportsHskScale(l2);

  const stops = useMemo(() => learningPathStops(l2, scale), [l2, scale]);
  const study = useStudySummary(l2Lang.code);

  return (
    <PageContainer maxWidth="3xl">
      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 40 }}
      >
        <View className="mb-6">
          <View className="flex-row flex-wrap items-center justify-between gap-2">
            <Text className="flex-1 text-2xl font-bold text-foreground">
              {t('path.title', { l2: l2Lang.name })}
            </Text>
            {showScale && <ScalePills value={scale} onChange={setScale} />}
          </View>
          <Text className="mt-2 text-sm text-muted-foreground">
            {t('path.estimate_note')}
          </Text>
          {loaded && level === undefined && (
            <Pressable
              onPress={() => router.push('/level-setup' as never)}
              className="mt-3 flex-row items-center gap-1"
            >
              <Text className="text-sm font-medium text-primary underline">
                {t('path.set_level')}
              </Text>
              <ChevronRight size={14} color={ICON_MUTED} />
            </Pressable>
          )}
        </View>

        {study.summary && <StudySummaryCue state={study} locale={l1Lang.code} compact />}
        <LearningPathRouteMap l2={l2} scale={scale} stops={stops} level={level} logged={study.summary?.lifetime.byLevel} locale={l1Lang.code} />

        <View className="mt-4 border-t border-border pt-6">
          {showScale && (
            <Text className="mt-3 text-xs leading-relaxed text-muted-foreground">
              {scale === '2010' ? t('path.note_2010') : t('path.note_2025')}{' '}
              {t('path.hsk_definition')}
            </Text>
          )}
          <MethodologyNote />
        </View>
      </ScrollView>
    </PageContainer>
  );
}

function ScalePills({
  value,
  onChange,
}: {
  value: LearningPathScale;
  onChange: (next: LearningPathScale) => void;
}) {
  const t = useT();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={t('label.scale')}
      className="flex-row rounded-full border border-border bg-muted p-0.5"
    >
      {LEARNING_PATH_SCALES.map((scale) => {
        const active = scale === value;
        return (
          <Pressable
            key={scale}
            onPress={() => onChange(scale)}
            accessibilityRole="radio"
            accessibilityState={{ checked: active }}
            className={`rounded-full px-3 py-1 ${segment(active)}`}
          >
            <Text
              className={`text-sm ${segmentLabel(active)}`}
            >
              HSK {scale}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
