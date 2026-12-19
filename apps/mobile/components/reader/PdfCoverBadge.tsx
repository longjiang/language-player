import { Text } from 'react-native';

export function PdfCoverBadge() {
  return (
    <Text testID="pdf-cover-badge" pointerEvents="none"
      className="absolute right-1 top-1 z-[1] rounded bg-background/95 px-1 py-0.5 text-[9px] font-semibold leading-none text-foreground">
      PDF
    </Text>
  );
}
