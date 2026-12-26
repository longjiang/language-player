import React from 'react';
import {
  View, Text, Modal, Pressable, useWindowDimensions,
} from 'react-native';
import { DemandKeyboardScrollView as KeyboardAwareScrollView } from '@/components/TranslationDemandViewport';
import { useT } from '@/hooks/use-t';
import { X } from 'lucide-react-native';
import { ICON_MUTED } from '@/lib/theme-colors';

export function AskAiDialog({ open, onClose, heading, children }: {
  open: boolean;
  onClose: () => void;
  heading: string;
  children: React.ReactNode;
}) {
  const t = useT();
  const { height: windowHeight } = useWindowDimensions();
  // Keep the top edge stable as the conversation grows; the body owns scrolling.
  const topInset = Math.round(windowHeight * 0.1);
  const maxDialogHeight = Math.round(windowHeight * 0.8);
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      <View
        className="flex-1 items-center bg-black/40 px-6"
        style={{ paddingTop: topInset, paddingBottom: topInset }}
      >
        <View
          className="w-full max-w-md overflow-hidden rounded-xl border border-border bg-card shadow-lg"
          style={{ maxHeight: maxDialogHeight }}
        >
          <View className="flex-row items-center justify-between border-b border-border px-4 py-3">
            <Text className="flex-1 text-base font-semibold text-foreground" numberOfLines={1}>
              {heading}
            </Text>
            <Pressable
              onPress={onClose}
              className="rounded p-1 active:bg-muted"
              accessibilityRole="button"
              accessibilityLabel={t('action.close')}
            >
              <X size={18} color={ICON_MUTED} />
            </Pressable>
          </View>
          {/* shrink-only (flex-1 would stretch the dialog to the cap): the
              scroll area takes its content height until the cap, then
              scrolls. */}
          <KeyboardAwareScrollView
            contentContainerClassName="px-4 py-4"
            style={{ flexShrink: 1 }}
            bottomOffset={16} keyboardShouldPersistTaps="handled"
          >
            {children}
          </KeyboardAwareScrollView>
        </View>
      </View>
    </Modal>
  );
}
