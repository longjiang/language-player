import React, { useState, useEffect, useCallback } from 'react';
import { View, Text } from 'react-native';
import { MenuView } from '@/components/ui/menu-view';
import { Pressable } from '@/components/ui/pressable';
import { useEffectiveOffline } from '@/contexts/SyncStatusContext';
import { useSpeech } from '@/hooks/use-speech';
import { getInstalledVoices } from '@/lib/device-voices';
import { useLanguage } from '@/contexts/LanguageContext';
import { useSettingsContext } from '@/contexts/SettingsContext';
import { useT } from '@/hooks/use-t';
import { getSampleSentence } from '@langplayer/shared';
import { Volume2, Square, ChevronDown } from 'lucide-react-native';
import { GiggyVoicePicker } from '@/components/reader/GiggyVoicePicker';
import { giggyReaderPilot } from '@/lib/giggy-reader';
import { ICON_MUTED, ICON_DESTRUCTIVE } from '@/lib/theme-colors';

const RATES = [0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0];

export function VoicePicker({ hideHeading = false, scope = 'pronunciation', languageCode }: { hideHeading?: boolean; scope?: 'pronunciation'|'reader'; languageCode?: string } = {}) {
  const { l2Lang } = useLanguage();
  const t = useT();
  const language = languageCode ?? l2Lang.code;
  const offline = useEffectiveOffline();
  const { getL2, updateL2, loaded } = useSettingsContext();
  const { speak, stop, isSpeaking } = useSpeech(language);
  const [voiceList, setVoiceList] = useState<{ identifier: string; name: string; language: string }[]>([]);

  const l2Settings = loaded ? getL2(language) : null;
  const rate = l2Settings?.speech.rate ?? 1.0;
  const selectedVoice = l2Settings?.speech.voiceURI ?? null;

  // Load installed voices from the session-wide enumeration cache (expo-speech
  // enumerates on both iOS and Android; the web build throws, which the loader
  // tolerates — the picker stays hidden).
  useEffect(() => {
    let cancelled = false;
    getInstalledVoices().then((voices) => {
      if (cancelled) return;
      setVoiceList(voices.map((v) => ({ identifier: v.identifier, name: `${v.name} (${v.lang})`, language: v.lang })));
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const l2Voices = voiceList.filter((v) => v.language.startsWith(language + '-') || v.language === language);

  const handleTest = useCallback(() => {
    if (isSpeaking) stop();
    else speak(getSampleSentence(language), language, rate);
  }, [isSpeaking, language, rate, speak, stop]);

  const ratePicker = (
      <View className="mb-2">
        <Text className="text-sm font-medium text-foreground mb-1.5">
          {t('label.speech_rate', { rate: rate.toFixed(2) })}
        </Text>
        <View className="flex-row gap-1.5 mt-2">
          {RATES.map((r) => (
            <Pressable
              key={r}
              onPress={() => updateL2(language, { speech: { ...l2Settings!.speech, rate: r } })}
              className={`flex-1 py-2 items-center rounded-md border ${rate === r ? 'bg-primary/10 border-primary' : 'border-border'}`}
            >
              <Text className={`text-xs ${rate === r ? 'text-primary font-semibold' : 'text-muted-foreground'}`}>{r}x</Text>
            </Pressable>
          ))}
        </View>
      </View>

  );
  if (scope==='reader' && !offline && giggyReaderPilot(language)) return <GiggyVoicePicker key={language} language={language} rate={rate}>{ratePicker}</GiggyVoicePicker>;

  return (
    <View className="mb-5">
      {!hideHeading && (
        <Text className="text-xs font-bold text-muted-foreground uppercase tracking-wide border-b border-border pb-2 mb-3">
          {t('setting.speech')}
        </Text>
      )}

      {/* Voice picker (only if voices are available) — native UIMenu/PopupMenu */}
      {voiceList.length > 0 && (
        <View className="mb-4">
          <Text className="text-sm font-medium text-foreground mb-1.5">{t('label.pronunciation_voice')}</Text>
          <MenuView
            onPressAction={({ nativeEvent }) => {
              const ev = nativeEvent.event;
              if (ev === '__auto__') {
                updateL2(language, { speech: { ...l2Settings!.speech, voiceURI: null } });
              } else {
                updateL2(language, { speech: { ...l2Settings!.speech, voiceURI: ev } });
              }
            }}
            actions={[
              // "Auto" option — always present, matching the web picker, so a
              // saved voice can always be reset to auto-selection.
              { id: '__auto__', title: t('label.auto_best_available'), state: selectedVoice ? ('on' as const) : ('off' as const) },
              // L2 voices (preferred).
              ...l2Voices.map((v) => ({
                id: v.identifier,
                title: v.name,
                state: (selectedVoice === v.identifier ? 'on' : 'off') as 'on' | 'off',
              })),
            ]}
          >
            <Pressable className="flex-row items-center justify-between rounded-lg border border-border bg-card px-3 py-3">
              <Text className="text-sm text-foreground flex-1" numberOfLines={1}>
                {selectedVoice
                  ? voiceList.find((v) => v.identifier === selectedVoice)?.name ?? t('label.custom_voice')
                  : l2Voices.length > 0
                    ? t('label.auto_best_available')
                    : t('label.auto_best_for', { l2: language.toUpperCase() })}
              </Text>
              <ChevronDown size={16} color={ICON_MUTED} />
            </Pressable>
          </MenuView>
        </View>
      )}

      {ratePicker}

      {/* Test button */}
      <Pressable
        onPress={handleTest}
        className={`flex-row items-center justify-center gap-2 rounded-lg px-3 py-3 mt-4 border ${
          isSpeaking ? 'border-destructive/30 bg-destructive/10' : 'border-border bg-card'
        }`}
      >
        {isSpeaking ? (
          <>
            <Square size={16} color={ICON_DESTRUCTIVE} />
            <Text className="text-sm font-medium text-destructive">{t('action.stop')}</Text>
          </>
        ) : (
          <>
            <Volume2 size={16} color={ICON_MUTED} />
            <Text className="text-sm font-medium text-muted-foreground">
              {t('label.play_pronunciation_for', { language: language === l2Lang.code ? l2Lang.name : t('lang.'+language) })}
            </Text>
          </>
        )}
      </Pressable>
    </View>
  );
}
