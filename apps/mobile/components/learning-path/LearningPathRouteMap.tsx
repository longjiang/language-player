import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Linking,
  Text,
  View,
} from 'react-native';
import {
  Check,
  Headphones,
  MessageSquare,
  SpellCheck,
  Trophy,
  type LucideIcon,
} from 'lucide-react-native';
import {
  LEVEL_TEXT_HEX_COLORS,
  learningPathExamForStop,
  studyTimeDuration,
  type LearningPathExam,
  type LearningPathScale,
  type LearningPathStop,
} from '@langplayer/shared';
import { useT } from '@/hooks/use-t';
import { ICON_MUTED, ICON_ON_PRIMARY } from '@/lib/theme-colors';
import { logwarn } from '@/lib/logger';

const DOT = 32;
const RAIL = 4;

interface RouteMapProps {
  logged?: Record<string, number>;
  locale?: string;
  l2: string;
  scale: LearningPathScale;
  stops: LearningPathStop[];
  level: number | undefined;
}

/** The vertical "train route" (SPEC-129), mobile port of the web map. */
export function LearningPathRouteMap({ l2, scale, stops, level, logged, locale = 'en' }: RouteMapProps) {
  return (
    <View>
      {stops.map((stop, index) => (
        <StopRow
          key={stop.numeric}
          stop={stop}
          loggedMs={logged?.[String(stop.numeric)] ?? 0}
          locale={locale}
          level={level}
          exam={learningPathExamForStop(l2, stop.numeric, scale)}
          isLast={index === stops.length - 1}
        />
      ))}
    </View>
  );
}

function StopRow({
  stop,
  level,
  exam,
  isLast,
  loggedMs,
  locale,
}: {
  loggedMs: number;
  locale: string;
  stop: LearningPathStop;
  level: number | undefined;
  exam: LearningPathExam | null;
  isLast: boolean;
}) {
  const t = useT();
  const passed = level !== undefined && stop.numeric < level;
  const current = level === stop.numeric;
  const dim = level !== undefined && stop.numeric > level;

  const openExam = () => {
    if (!exam) return;
    Linking.openURL(exam.url).catch((error) => {
      logwarn('learning path exam link failed', error); // non-info-level: OS link failure — stack trace needed
    });
  };

  return (
    <View className={`relative pl-12 ${isLast ? '' : 'pb-10'}`}>
      <View
        style={{
          position: 'absolute',
          left: DOT / 2 - RAIL / 2,
          top: DOT,
          bottom: 0,
          width: RAIL,
          borderRadius: RAIL / 2,
          backgroundColor: stop.hexColor,
          opacity: dim ? 0.35 : 1,
        }}
      />

      <View
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: DOT,
          height: DOT,
          borderRadius: DOT / 2,
          borderWidth: 2,
          borderColor: stop.hexColor,
          backgroundColor: passed || current ? stop.hexColor : undefined,
          alignItems: 'center',
          justifyContent: 'center',
        }}
        className={passed || current ? undefined : 'bg-background'}
      >
        {passed && <Check size={16} color={ICON_ON_PRIMARY} />}
        {current && (
          <View
            style={{
              width: 10,
              height: 10,
              borderRadius: 5,
              backgroundColor: ICON_ON_PRIMARY,
            }}
          />
        )}
      </View>

      {current && <PulseRing color={stop.hexColor} />}

      <View accessibilityState={{ selected: current }}>
        <View className="flex-row flex-wrap items-center gap-2">
          <Text
            className="text-lg font-semibold"
            style={{ color: LEVEL_TEXT_HEX_COLORS[stop.numeric] }}
          >
            {t('path.level_title', {
              category: t('level.name', { level: stop.numeric }),
              level: stop.label,
            })}
          </Text>
          {current && (
            <Text className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
              {t('path.you_are_here')}
            </Text>
          )}
        </View>

        <View className="mt-2 flex-row flex-wrap items-baseline gap-x-4 gap-y-1">
          <Text className="text-sm text-foreground">
            <Text className="font-medium">{t('path.time_investment')}: </Text>
            {t('path.hours_range', { low: stop.range.low, high: stop.range.high })}
          </Text>
        </View>
        {loggedMs > 0 && <Text className="mt-1 text-sm font-medium text-primary">{t('study_time.time_logged', { time: studyTimeDuration(loggedMs, locale, t) })}</Text>}

        <ActivityRow
          icon={SpellCheck}
          label={t('path.vocabulary_syntax')}
          value={t('path.hours_approx', { num: stop.activities.vocabulary })}
        />
        <ActivityRow
          icon={Headphones}
          label={t('path.input_audio_text')}
          value={t('path.hours_approx', { num: stop.activities.input })}
        />
        <ActivityRow
          icon={MessageSquare}
          label={t('path.conversation_practice')}
          value={t('path.hours_approx', { num: stop.activities.conversation })}
        />

        {exam && (
          <View className="mt-3 flex-row items-start gap-2">
            <Trophy size={16} color={ICON_MUTED} style={{ marginTop: 2 }} />
            <Text className="flex-1 text-sm text-foreground">
              <Text className="font-medium">{t('path.milestone')}: </Text>
              <Text className="text-primary underline" onPress={openExam}>
                {t('path.pass_exam', {
                  exam: t(exam.titleKey, exam.titleValues),
                })}
              </Text>
            </Text>
          </View>
        )}
      </View>
    </View>
  );
}

function ActivityRow({
  icon: Icon,
  label,
  value,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
}) {
  return (
    <View className="mt-1 flex-row items-center gap-2">
      <Icon size={16} color={ICON_MUTED} />
      <Text className="text-sm text-foreground">
        <Text className="font-medium">{label}: </Text>
        <Text className="text-muted-foreground">{value}</Text>
      </Text>
    </View>
  );
}

/**
 * The "you are here" halo. Replaced by a static ring when the OS asks for
 * reduced motion; the dot and the label remain, so the marker never depends on
 * the animation alone.
 */
function PulseRing({ color }: { color: string }) {
  const [reduceMotion, setReduceMotion] = useState<boolean | null>(null);
  const progress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (!cancelled) setReduceMotion(value);
      })
      .catch(() => {
        if (!cancelled) setReduceMotion(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (reduceMotion !== false) return;
    const animation = Animated.loop(
      Animated.timing(progress, {
        toValue: 1,
        duration: 2000,
        easing: Easing.out(Easing.ease),
        useNativeDriver: true,
      }),
    );
    animation.start();
    return () => animation.stop();
  }, [progress, reduceMotion]);

  if (reduceMotion !== false) {
    return (
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: DOT,
          height: DOT,
          borderRadius: DOT / 2,
          borderWidth: 2,
          borderColor: color,
          opacity: 0.45,
          transform: [{ scale: 1.35 }],
        }}
      />
    );
  }

  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        width: DOT,
        height: DOT,
        borderRadius: DOT / 2,
        borderWidth: 2,
        borderColor: color,
        opacity: progress.interpolate({
          inputRange: [0, 0.7, 1],
          outputRange: [0.65, 0, 0],
        }),
        transform: [
          {
            scale: progress.interpolate({
              inputRange: [0, 1],
              outputRange: [1, 1.9],
            }),
          },
        ],
      }}
    />
  );
}
