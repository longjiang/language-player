import { useColorScheme } from 'nativewind';
import { semanticColorsForMobile } from '@langplayer/shared';

// SVG and native menu props need resolved colors. Reuse one palette per
// scheme instead of converting the entire token set in every list row.
const light = semanticColorsForMobile('light');
const dark = semanticColorsForMobile('dark');

export function usePalette() {
  return useColorScheme().colorScheme === 'dark' ? dark : light;
}
