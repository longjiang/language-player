import React, { useCallback, useState } from 'react';
import { View, Text, TextInput, ActivityIndicator } from 'react-native';
import { AskAiDialog } from '@/components/AskAiDialog';
import { Button, buttonTextClass } from '@/components/ui/button';
import { useStreamingExplanation } from '@langplayer/api-client';
import { ASK_AI_PREAMBLE } from '@langplayer/shared';
import { useT } from '@/hooks/use-t';
import { ICON_MUTED, ICON_PRIMARY, ICON_ON_PRIMARY } from '@/lib/theme-colors';
import { Sparkles, Send } from 'lucide-react-native';

/** Ask-AI modal for the docs (web docs AskAiDialog parity). */
function AskAiSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const t = useT();
  const [question, setQuestion] = useState('');
  const { text, error, loading, stream, reset } = useStreamingExplanation();

  const ask = useCallback(() => {
    const q = question.trim();
    if (!q || loading) return;
    void stream(`${ASK_AI_PREAMBLE}\n\nQuestion: ${q}`);
  }, [question, loading, stream]);

  const close = useCallback(() => {
    onClose();
    reset();
    setQuestion('');
  }, [onClose, reset]);

  return (
    <AskAiDialog open={visible} onClose={close} heading={t('action.ask_ai')}>
      <TextInput
        multiline
        value={question}
        onChangeText={setQuestion}
        placeholder={t('docs.ask_ai_placeholder')}
        placeholderTextColor={ICON_MUTED}
        className="min-h-[80px] max-h-32 rounded-md border border-border bg-background p-3 text-sm text-foreground"
        accessibilityLabel={t('docs.ask_ai_placeholder')}
      />
      <View className="mt-3 items-end">
        <Button
          onPress={ask}
          disabled={loading || !question.trim()}
          size="sm"
          accessibilityRole="button"
        >
          {loading ? (
            <ActivityIndicator size="small" color={ICON_ON_PRIMARY} />
          ) : (
            <Send size={14} color={ICON_ON_PRIMARY} />
          )}
          <Text className={buttonTextClass('default')}>{t('action.ask_ai')}</Text>
        </Button>
      </View>
      {text ? (
        <View className="mt-3 rounded-md border border-border bg-muted/40 p-3">
          <Text className="text-sm leading-5 text-foreground">{text}</Text>
        </View>
      ) : null}
      {loading && !text ? (
        <View className="mt-3 flex-row items-center gap-2">
          <ActivityIndicator size="small" color={ICON_MUTED} />
          <Text className="text-xs text-muted-foreground">{t('msg.loading')}</Text>
        </View>
      ) : null}
      {error ? (
        <Text className="mt-2 text-xs text-destructive">{error}</Text>
      ) : null}
    </AskAiDialog>
  );
}

/**
 * Ready-to-mount "Ask AI" button + modal for the docs screens (listing and
 * detail views) — asks questions about how to use the app.
 */
export function AskAiButton({ label = true }: { label?: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        onPress={() => setOpen(true)}
        variant="outline"
        size="sm"
        accessibilityRole="button"
        accessibilityLabel={t('action.ask_ai')}
      >
        <Sparkles size={14} color={ICON_PRIMARY} />
        {label && <Text className={buttonTextClass('outline')}>{t('action.ask_ai')}</Text>}
      </Button>
      <AskAiSheet visible={open} onClose={() => setOpen(false)} />
    </>
  );
}
