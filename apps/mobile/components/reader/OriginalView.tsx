import { View, Text } from 'react-native';
import { AlignLeft, File, ImageIcon } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, buttonTextClass } from '@/components/ui/button';
import { useResponsive } from '@/hooks/use-responsive';
import { ICON_MUTED } from '@/lib/theme-colors';
import { useT } from '@/hooks/use-t';
import { ZoomableImage } from './ZoomableImage';

export function ViewSwitch({ original, pdf, toggle }: {
  original: boolean; pdf?: boolean; toggle: () => void;
}) {
  const t = useT();
  const { isMd } = useResponsive();
  const insets = useSafeAreaInsets();
  const label = t(original ? 'action.show_text' : pdf ? 'action.show_page' : 'action.show_image');
  const Icon = original ? AlignLeft : pdf ? File : ImageIcon;
  return (
    <View className="absolute left-4 z-40" style={{ top: insets.top + 10.5 }}>
      <Button variant="outline" size="sm" onPress={toggle} accessibilityRole="button" accessibilityLabel={label}>
        <Icon size={14} color={ICON_MUTED} />
        {isMd && <Text className={buttonTextClass('outline')}>{label}</Text>}
      </Button>
    </View>
  );
}

export function OriginalView({ src, alt }: { src: string; alt: string }) {
  const insets = useSafeAreaInsets();
  return (
    <View className="flex-1" style={{ paddingTop: insets.top + 57, paddingBottom: insets.bottom + 40 }}>
      <ZoomableImage uri={src} accessibilityLabel={alt} style={{ width: '100%', height: '100%' }} />
    </View>
  );
}
