import React, { useState } from 'react';
import {
  View, Text, Modal, ScrollView, Pressable, KeyboardAvoidingView, Platform, useWindowDimensions,
} from 'react-native';
import { useT } from '@/hooks/use-t';
import { AiExplanation } from '@/components/dictionary/AiExplanation';
import {
  type AiFollowUpPreset,
  type ReaderAiContent,
} from '@langplayer/utils';
import { X } from 'lucide-react-native';
import { ICON_MUTED } from '@/lib/theme-colors';

interface ReaderAskAiSheetProps {
  open: boolean;
  onClose: () => void;
  /** The reading subject (title) shown in the modal header. */
  title: string;
  /** The reader's content snapshot for the summary presets. */
  content: ReaderAiContent;
  /** The summary preset set for this reader (text page / epub). */
  presets: AiFollowUpPreset[];
  /** Fired when a quote chip is tapped (opens the reader search for that text). */
  onQuotePress?: (original: string) => void;
  /** Persist the chat transcript under this storage key (per note/page/book). */
  storageKey?: string;
}

/**
 * Reader "Ask AI" summary chat — a modal styled identically to the reader's
 * TOC / Search dialogs, anchored near the top of the screen with its height
 * following the transcript (see `topInset`). No auto-response: the user taps a
 * summary preset button or types a message to get a response. Preloads the
 * reader's summary follow-up buttons; shared by the notes / web / image / epub
 * readers.
 */
export function ReaderAskAiSheet({ open, onClose, title, content, presets, onQuotePress, storageKey }: ReaderAskAiSheetProps) {
  const t = useT();
  const { height: windowHeight } = useWindowDimensions();
  /** Measured height of the backdrop box (screen height, less the keyboard
   *  while it is open, because KeyboardAvoidingView shrinks it). The dialog's
   *  ceiling is derived from it, so the cap tracks the visible area. */
  const [boxHeight, setBoxHeight] = useState<number | null>(null);
  // The dialog's TOP edge must not move when the transcript grows or shrinks.
  // The old fixed `h-[80%]` box, centred, put it at 10% of the screen height:
  // keep that as a fixed inset and let the HEIGHT follow the content, capped
  // at the same 80% (so an empty chat is short instead of drawing a dialog
  // full of dead space, while a long transcript scrolls). The ceiling is
  // computed from the measured box rather than a percentage, and falls back to
  // the window until the first layout so the first frame is already capped.
  const topInset = Math.round(windowHeight * 0.1);
  const maxDialogHeight = Math.max(
    120,
    Math.round((boxHeight ?? windowHeight) - topInset * 2),
  );
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        className="flex-1"
      >
        <View
          className="flex-1 items-center bg-black/40 px-6"
          style={{ paddingTop: topInset, paddingBottom: topInset }}
          onLayout={(e) => {
            const next = Math.round(e.nativeEvent.layout.height);
            setBoxHeight((prev) => (prev != null && Math.abs(prev - next) < 1 ? prev : next));
          }}
        >
          <View
            className="w-full max-w-md overflow-hidden rounded-xl border border-border bg-card shadow-lg"
            style={{ maxHeight: maxDialogHeight }}
          >
            <View className="flex-row items-center justify-between border-b border-border px-4 py-3">
              <Text className="flex-1 text-base font-semibold text-foreground" numberOfLines={1}>
                {t('action.ask_ai')}
              </Text>
              <Pressable
                onPress={onClose}
                className="rounded p-1 active:bg-muted"
                accessibilityLabel={t('action.close')}
              >
                <X size={18} color={ICON_MUTED} />
              </Pressable>
            </View>
            {/* shrink-only (flex-1 would stretch the dialog to the cap): the
                scroll area takes its content height until the cap, then
                scrolls. */}
            <ScrollView
              className="px-4 py-4"
              style={{ flexShrink: 1 }}
              keyboardShouldPersistTaps="handled"
            >
              <AiExplanation
                word={title}
                entryFound={true}
                demandMode
                storageKey={storageKey}
                followUpPresets={presets}
                readerContent={content}
                quoteChips={!!onQuotePress}
                onQuotePress={onQuotePress}
              />
            </ScrollView>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
