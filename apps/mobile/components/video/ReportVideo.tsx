import React, { useState } from 'react';
import { ActivityIndicator, Text, TextInput, View, ScrollView } from 'react-native';
import { Flag, Plus, Send, X } from 'lucide-react-native';
import Toast from 'react-native-toast-message';
import { reportVideo, suggestVideo, videoReportReasons, type VideoReportReason } from '@langplayer/api-client';
import { Button, buttonTextClass } from '@/components/ui/button';
import { Pressable } from '@/components/ui/pressable';
import * as Dialog from '@/components/ui/dialog';
import { useT } from '@/hooks/use-t';
import { PYTHON_API_URL } from '@/lib/api-url';
import { ICON_MUTED, ICON_ON_PRIMARY } from '@/lib/theme-colors';

export function ReportVideo({ id, language, suggestion }: { id: string; language: string; suggestion?: { title: string; channel_id?: string } }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<VideoReportReason | ''>('');
  const [details, setDetails] = useState('');
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const label = t(suggestion ? 'video.suggest' : 'video.report');
  const Icon = suggestion ? Plus : Flag;
  const other = reason === 'option.other';
  const disabled = pending || (!suggestion && (!reason || (other && !details.trim())));

  function close() {
    setOpen(false);
    setReason('');
    setDetails('');
    setFailed(false);
  }

  async function send() {
    if (disabled) return;
    setPending(true);
    setFailed(false);
    try {
      if (suggestion) await suggestVideo(PYTHON_API_URL, id, language, suggestion.title, suggestion.channel_id);
      else if (reason) await reportVideo(PYTHON_API_URL, id, language, reason, details);
      close();
      Toast.show({ type: suggestion ? 'videoSuggestion' : 'success', text1: t(suggestion ? 'video.suggestion_received' : 'video.report_sent') });
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => setOpen(true)} className="rounded p-1.5 active:bg-muted">
        <Icon size={16} color={ICON_MUTED} />
      </Pressable>
      <Dialog.Root open={open} onOpenChange={value => { if (!value && !pending) close(); }}>
        <Dialog.Portal>
          <Dialog.Content containerClassName="px-4">
            <View className="flex-row items-center justify-between">
              <Dialog.Title className="text-lg font-semibold text-foreground">{label}</Dialog.Title>
              <Pressable accessibilityLabel={t('action.close')} hitSlop={8} disabled={pending} onPress={close}>
                <X size={18} color={ICON_MUTED} />
              </Pressable>
            </View>
            {suggestion ? <Text className="text-foreground">{suggestion.title}</Text> : (
              <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 340 }}>
              <View pointerEvents={pending ? 'none' : 'auto'} className="gap-2">
                <Text className="text-sm text-foreground">{t('label.reason')}</Text>
                {/* iOS reverses popup menus above their trigger. Keep the order fixed. */}
                {videoReportReasons.map(key => (
                  <Pressable key={key} accessibilityRole="radio" accessibilityState={{ checked: reason === key }}
                    onPress={() => setReason(key)}
                    className="min-h-11 flex-row items-center gap-3 rounded-md px-2 active:bg-muted">
                    <View className={`h-4 w-4 rounded-full border ${reason === key ? 'border-primary bg-primary' : 'border-muted-foreground'}`} />
                    <Text className="flex-1 text-foreground">{t(key)}</Text>
                  </Pressable>
                ))}
                {other && (
                  <>
                    <Text className="text-sm text-foreground">{t('placeholder.please_specify')} *</Text>
                    <TextInput multiline maxLength={2000} textAlignVertical="top" editable={!pending}
                      accessibilityLabel={t('placeholder.please_specify')} value={details} onChangeText={setDetails}
                      className="h-24 rounded-md border border-input p-3 text-foreground" />
                  </>
                )}
              </View>
              </ScrollView>
            )}
            {failed && <Text accessibilityRole="alert" className="text-destructive">{t('error.something_went_wrong')}</Text>}
            <View className="flex-row justify-end gap-3">
              <Button variant="outline" disabled={pending} onPress={close}>
                <Text className={buttonTextClass('outline')}>{t('action.cancel')}</Text>
              </Button>
              <Button disabled={disabled} onPress={send}>
                <Text className={buttonTextClass('default')}>{t('action.send')}</Text>
                {pending ? <ActivityIndicator color={ICON_ON_PRIMARY} /> : <Send size={16} color={ICON_ON_PRIMARY} />}
              </Button>
            </View>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
