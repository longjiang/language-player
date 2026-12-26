import { DemandKeyboardScrollView as KeyboardAwareScrollView } from '@/components/TranslationDemandViewport';
import React from 'react';
import { View } from 'react-native';
import { X } from 'lucide-react-native';
import * as Dialog from '@/components/ui/dialog';
import { useT } from '@/hooks/use-t';
import { ICON_MUTED } from '@/lib/theme-colors';
import type { GrammarItemRow } from '@/lib/grammar';
import { GrammarPointPanel } from './GrammarPointPanel';

/**
 * One grammar point's detail view in a modal (SPEC-121).
 *
 * The body is `GrammarPointPanel` — the same content the web dialog and the web detail page
 * render — so the mobile dialog is a container, not a second implementation. It is a dialog
 * rather than a route because the student is in the middle of a task: closing it returns to the
 * exercise with nothing lost.
 */
export function GrammarPointDialog({
  row,
  extraExamples,
  matchedBank,
  onClose,
}: {
  row: GrammarItemRow | null;
  extraExamples: string[];
  /** The matched 2010 point, as a label + navigation callback (SPEC-119 § Mobile port). */
  matchedBank?: { label: string; onPress: () => void } | null;
  onClose: () => void;
}) {
  const t = useT();

  return (
    <Dialog.Root
      open={row !== null}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Content className="max-h-[85%] max-w-2xl">
          <View className="flex-row items-center gap-2">
            <Dialog.Title className="flex-1">{t('title.focus_on_form')}</Dialog.Title>
            <Dialog.Close
              accessibilityRole="button"
              accessibilityLabel={t('action.close')}
              className="rounded p-1.5"
            >
              <X size={18} color={ICON_MUTED} />
            </Dialog.Close>
          </View>
          <KeyboardAwareScrollView bottomOffset={16} keyboardShouldPersistTaps="handled" style={{ maxHeight: 520, flexGrow: 0, flexShrink: 1 }}>
            {row && (
              <GrammarPointPanel
                keyboardAwareParent
                row={row}
                scale="2025"
                extraExamples={extraExamples}
                matchedBank={matchedBank}
              />
            )}
          </KeyboardAwareScrollView>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
