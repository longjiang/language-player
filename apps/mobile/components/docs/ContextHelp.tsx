import React, { lazy, Suspense, useState } from 'react';
import { ActivityIndicator, Modal, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CircleHelp } from 'lucide-react-native';
import { useSegments } from 'expo-router';
import { contextHelp, type HelpArticle } from '@langplayer/shared';
import { useT } from '@/hooks/use-t';
import { usePalette } from '@/hooks/use-palette';
import { Button } from '@/components/ui/button';

// The full reader is only needed on demand. Metro packages it for offline use.
const Reader = lazy(async () => ({ default: (await import('./DocsScreen')).DocsScreen }));

export function ScreenHelp() {
  const segments = useSegments();
  const article = contextHelp(segments);
  return article ? <ContextHelp key={article} article={article} /> : null;
}

/** Present over the task (including open sheets) without changing the navigation stack. */
export function ContextHelp({ article }: { article: HelpArticle }) {
  const [open, setOpen] = useState(false);
  const insets = useSafeAreaInsets();
  const t = useT();
  const colors = usePalette();
  const close = () => setOpen(false);
  return (
    <>
      <Button onPress={() => setOpen(true)} variant="ghost" size="icon" className="size-11 shrink-0"
        testID="context-help" accessibilityRole="button" accessibilityLabel={t('title.docs')}>
        <CircleHelp size={20} color={colors.mutedForeground} />
      </Button>
      {open && (
        <Modal visible animationType="slide" onRequestClose={close}>
          <View style={{ flex: 1, backgroundColor: colors.background,
            paddingTop: insets.top, paddingBottom: insets.bottom,
            paddingLeft: insets.left, paddingRight: insets.right }}>
            <View className="flex-1" accessibilityViewIsModal onAccessibilityEscape={close}>
              <Suspense fallback={<ActivityIndicator accessibilityLabel={t('msg.loading')} />}>
                <Reader article={article} onClose={close} />
              </Suspense>
            </View>
          </View>
        </Modal>
      )}
    </>
  );
}
