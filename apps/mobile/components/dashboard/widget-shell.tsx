import React from 'react';
import { View, Text, Pressable, type ViewStyle, type StyleProp } from 'react-native';
import { ChevronRight, type LucideIcon } from 'lucide-react-native';
import { useColorScheme } from 'nativewind';
import { lightSemantic, darkSemantic, hslToHex, type DashboardWidgetId } from '@langplayer/shared';
import { useT } from '@/hooks/use-t';
import { useLanguage } from '@/contexts/LanguageContext';


interface DashboardWidgetShellProps {
  id: DashboardWidgetId;
  title: string;
  onTitlePress?: () => void;
  /** Study Tools has no header link or chevron (SPEC-146). */
  showChevron?: boolean;
  hideHeading?: boolean;
  icon?: LucideIcon;
  /** Optional level badge next to the title (Explore Media, Study Tools). */
  badge?: React.ReactNode;
  /** Put the badge directly after the title text instead of at the right edge. */
  badgeInline?: boolean;
  /** Smaller title/icon for the 1×1 variant (Playlists, Liked Videos, Review). */
  compact?: boolean;
  /** Extra header controls (e.g. Live TV's mute toggle), placed before the chevron. */
  headerActions?: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  bodyStyle?: StyleProp<ViewStyle>;
  testID?: string;
  children: React.ReactNode;
}

/**
 * Mobile port of the shared dashboard card chrome (SPEC-146). A fixed-footprint
 * card with a 32px header strip (so the title and chevron share the same
 * 16px centre line, concentric with the 16px corner radius), an optional title
 * link / section chevron with a 44×44 hit target, and a body that never scrolls
 * vertically.
 */
export function DashboardWidgetShell({
  id,
  title,
  onTitlePress,
  showChevron = true,
  hideHeading = false,
  icon: Icon,
  badge,
  badgeInline = false,
  compact = false,
  headerActions,
  className,
  bodyClassName,
  bodyStyle,
  testID,
  children,
}: DashboardWidgetShellProps) {
  const t = useT();
  const { l1Lang } = useLanguage();
  const palette = useColorScheme().colorScheme === 'dark' ? darkSemantic : lightSemantic;
  const accent = ['books', 'notes', 'web-reader'].includes(id) ? palette.level2Text
    : ['review', 'study-tools', 'saved-words'].includes(id) ? palette.level3Text : palette.level6Text;
  const rtl = l1Lang.direction === 'rtl';
  const heading = (
    <Text
      accessibilityRole="header"
      numberOfLines={1}
      adjustsFontSizeToFit minimumFontScale={0.85}
      className={[
        'font-semibold text-foreground',
        onTitlePress || badgeInline ? 'shrink' : 'flex-1',
        compact ? 'text-xs' : 'text-sm',
        ['ar', 'th'].includes(l1Lang.code) ? 'leading-6' : 'leading-5',
        rtl ? 'text-right' : 'text-left',
      ].join(' ')}
    >
      {title}
    </Text>
  );

  return (
    <View
      testID={testID ?? `dashboard-widget-${id}`}
      accessibilityLabel={title}
      className={`relative flex h-full w-full flex-col overflow-hidden rounded-2xl border border-border bg-card ${className ?? ''}`}
    >
      {hideHeading ? (
        <Text accessibilityRole="header" style={{ position: 'absolute', opacity: 0, height: 1, width: 1 }}>
          {title}
        </Text>
      ) : (
        <View
          className={`${compact ? 'h-8' : 'h-9'} shrink-0 items-center ${rtl ? 'flex-row-reverse' : 'flex-row'} ${
            compact ? 'gap-1' : 'gap-1.5'
          } ${rtl ? 'pr-3' : 'pl-3'}`}
        >
          {Icon && (
            <Icon size={16} color={hslToHex(accent)} />
          )}
          {badgeInline ? (
            <View className={`flex-1 flex-row items-center gap-1.5 ${rtl ? 'flex-row-reverse' : 'flex-row'}`}>
              {onTitlePress ? (
                <Pressable
                  onPress={onTitlePress}
                  accessibilityRole="link"
                  accessibilityLabel={title}
                  className="min-w-0 shrink"
                >
                  {heading}
                </Pressable>
              ) : (
                heading
              )}
              {badge}
            </View>
          ) : (
            <>
              {onTitlePress ? (
                <Pressable
                  onPress={onTitlePress}
                  accessibilityRole="link"
                  accessibilityLabel={title}
                  className="min-w-0 flex-1 justify-center"
                >
                  {heading}
                </Pressable>
              ) : (
                heading
              )}
              {badge}
            </>
          )}
          {headerActions}
          {showChevron && onTitlePress && (
            <Pressable
              onPress={onTitlePress}
              accessibilityRole="link"
              accessibilityLabel={t('dashboard.open_section', { title })}
              hitSlop={6}
              className="h-8 w-8 shrink-0 items-center justify-center active:opacity-70"
              testID={`dashboard-open-${id}`}
            >
              <View className="h-7 w-7 items-center justify-center rounded-full">
                <ChevronRight
                  size={12}
                  color={hslToHex(palette.mutedForeground)}
                  style={rtl ? { transform: [{ rotate: '180deg' }] } : undefined}
                />
              </View>
            </Pressable>
          )}
        </View>
      )}
      <View
        className={`relative flex-1 flex-col ${bodyClassName ?? ''}`}
        style={[{ minHeight: 0 }, bodyStyle]}
      >
        {children}
      </View>
    </View>
  );
}
