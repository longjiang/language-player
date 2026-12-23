import type { ComponentProps } from 'react';
import { Bookmark } from 'lucide-react-native';
import { useColorScheme } from 'nativewind';
import { semanticColorsForMobile } from '@langplayer/shared';

interface Props {
  saved: boolean;
  size: number;
  tone?: 'foreground' | 'secondaryForeground' | 'mutedForeground';
  style?: ComponentProps<typeof Bookmark>['style'];
}

/** Both paths must explicitly set fill: passing undefined overrides Lucide
 * Native's default "none" and the native SVG renderer can paint an unsaved
 * outline solid black. Use the theme's actual stroke color for saved fill. */
export function SavedWordBookmark({ saved, size, tone = 'foreground', style }: Props) {
  const { colorScheme } = useColorScheme();
  const colors = semanticColorsForMobile(colorScheme === 'dark' ? 'dark' : 'light');
  const color = colors[tone];
  return <Bookmark size={size} color={color} fill={saved ? color : 'none'} style={style} />;
}
