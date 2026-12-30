import React, { useEffect, useState } from 'react';
import { View, Text, Image, type StyleProp, type ViewStyle } from 'react-native';
import { Play } from 'lucide-react-native';
import { usePalette } from '@/hooks/use-palette';
import { levelBgClass } from '@/lib/level-colors';
import { dashboardLevelBadge, durationBadgeLabel } from '@/lib/dashboard-format';

/** The optional learner-level badge beside the Explore Media / Study Tools title. */
export function DashboardLevelBadge({
  level,
  l2Code,
}: {
  level: number | undefined;
  l2Code: string;
}) {
  const label = dashboardLevelBadge(level, l2Code);
  if (label == null) return null;
  return (
    <View
      accessibilityLabel={label}
      className={`shrink-0 rounded px-1.5 py-0.5 ${levelBgClass(level!)}`}
    >
      <Text className="text-[10px] font-semibold text-primary-foreground">{label}</Text>
    </View>
  );
}

/** Duration chip at the trailing edge of the thumbnail. */
export function VideoDurationBadge({
  duration,
  className,
}: {
  duration: number | string | null | undefined;
  className?: string;
}) {
  const label = durationBadgeLabel(duration);
  if (label == null) return null;
  return (
    <View
      pointerEvents="none"
      className={`absolute bottom-1.5 end-1.5 rounded bg-background/85 px-1.5 py-0.5 ${className ?? ''}`}
    >
      <Text className="text-[10px] font-semibold leading-none tabular-nums text-foreground">
        {label}
      </Text>
    </View>
  );
}

/** Playlist count chip: play icon + number, over the cover thumbnail. */
export function PlaylistCountBadge({ count }: { count: number }) {
  const { foreground } = usePalette();
  return (
    <View
      pointerEvents="none"
      className="absolute bottom-1.5 start-1.5 flex-row items-center gap-0.5 rounded bg-background/85 px-1.5 py-0.5"
    >
      <Play size={10} color={foreground} fill={foreground} />
      <Text className="text-[10px] font-semibold leading-none tabular-nums text-foreground">
        {count}
      </Text>
    </View>
  );
}

/**
 * Remote thumbnail with a muted placeholder while it loads / when it fails.
 * The placeholder is the token-based `bg-muted`, never a hardcoded color.
 */
export function DashboardImage({
  uri,
  style,
  className,
  onFail,
  resizeMode = 'cover',
  fallback,
  testID,
}: {
  uri?: string | null;
  style?: StyleProp<ViewStyle>;
  className?: string;
  onFail?: () => void;
  resizeMode?: 'cover' | 'contain';
  fallback?: React.ReactNode;
  testID?: string;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [uri]);
  if (!uri || failed) {
    return (
      <View
        testID={testID}
        className={`items-center justify-center bg-muted ${className ?? ''}`}
        style={style}
      >
        {fallback ?? null}
      </View>
    );
  }
  return (
    <View testID={testID} className={`overflow-hidden bg-muted ${className ?? ''}`} style={style}>
      <Image
        source={{ uri }}
        style={{ width: '100%', height: '100%' }}
        resizeMode={resizeMode}
        onError={() => {
          setFailed(true);
          onFail?.();
        }}
      />
    </View>
  );
}
