'use client';

import React, { useState, useEffect } from 'react';
import { getSampleSentence } from '@langplayer/shared';
import { speechSynthesisOrNull, useSpeech } from '@/hooks/use-speech';
import { useLanguage } from '@/providers/language-provider';
import { useSettingsContext } from '@/providers/settings-provider';
import { useT } from '@/hooks/use-t';
import { useNetworkOnline } from '@/hooks/use-network-online';
import { languageName } from '@/lib/language-data';
import { giggyReaderPilot, GIGGY_READER_PREVIEWS } from '@/lib/giggy-reader';
import { GiggyReaderVoicePicker } from '@/components/giggy-reader-voice-picker';
import { Volume2, Square } from 'lucide-react';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem, SelectSeparator } from '@/components/ui/select';

interface VoicePickerProps {
  className?: string;
  scope?: 'pronunciation' | 'reader';
  languageCode?: string;
}

/** Voice picker dropdown for TTS settings. Auto-selects best voice per language.
 *  Speech settings are persisted via l2.speech (V2 unified store). */
export function VoicePicker({ className = '', scope = 'pronunciation', languageCode }: VoicePickerProps) {
  const { l1, l2 } = useLanguage();
  const t = useT();
  const online = useNetworkOnline();
  const { getL2, updateL2, loaded } = useSettingsContext();
  const voiceLanguage = languageCode ?? l2?.code;
  const { getAllVoices, speak, stop, isSpeaking } = useSpeech(voiceLanguage);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);

  const l2Settings = loaded && voiceLanguage ? getL2(voiceLanguage) : null;
  const voiceURI = l2Settings?.speech.voiceURI ?? undefined;
  const rate = l2Settings?.speech.rate ?? 1.0;

  useEffect(() => {
    // Voices may load asynchronously
    const loadVoices = () => {
      setVoices(getAllVoices());
    };
    loadVoices();
    const synth = speechSynthesisOrNull();
    synth?.addEventListener('voiceschanged', loadVoices);
    return () => synth?.removeEventListener('voiceschanged', loadVoices);
  }, [getAllVoices]);

  // Only voices for the current L2 are offered — unrelated voices don't apply
  // to this language and would read it with the wrong phonetics.
  const l2Voices = voiceLanguage ? voices.filter(v => (online || v.localService !== false) && (v.lang.startsWith(`${voiceLanguage}-`) || v.lang === voiceLanguage)) : [];

  const autoValue = '__auto__';
  const enhancedLanguage = online && scope === 'reader' && giggyReaderPilot(voiceLanguage) ? voiceLanguage : undefined;
  const enhancedReader = !!enhancedLanguage;

  const rateSlider = (
      <div className="space-y-1.5">
        <label className="text-sm font-medium text-muted-foreground">
          {t('label.speech_rate', { rate: rate.toFixed(2) })}
        </label>
        <input
          type="range"
          min="0.25"
          max="2"
          step="0.05"
          value={rate}
          onChange={e => {
            if (!voiceLanguage || !l2Settings) return;
            updateL2(voiceLanguage, { speech: { ...l2Settings.speech, rate: parseFloat(e.target.value) } });
          }}
          className="w-full accent-primary"
        />
        <div className="flex justify-between text-xs text-muted-foreground">
          <span>{t('setting.slow')}</span>
          <span>{t('setting.fast')}</span>
        </div>
      </div>

  );

  return (
    <div className={`min-w-0 w-full max-w-full space-y-3 ${className}`}>
      {/* Only the pronunciation settings (or reader fallback outside the pilot) expose system voices. */}
      {!enhancedReader && <div className="min-w-0 space-y-1.5">
        <label className="text-sm font-medium text-muted-foreground">{t('label.pronunciation_voice')}</label>
        <Select
          value={voiceURI ?? autoValue}
          onValueChange={(v) => {
            if (!voiceLanguage || !l2Settings) return;
            updateL2(voiceLanguage, { speech: { ...l2Settings.speech, voiceURI: v === autoValue ? null : v } });
          }}
        >
          <SelectTrigger className="w-full min-w-0 max-w-full">
            <SelectValue className="min-w-0 flex-1 truncate" placeholder={t('label.auto_best_for', { l2: voiceLanguage?.toUpperCase() ?? 'L2' })} />
          </SelectTrigger>
          <SelectContent className="max-h-[min(var(--radix-select-content-available-height),20rem)]">
            {/* Auto option */}
            <SelectItem value={autoValue}>
              <span className="truncate">{t('label.auto_best_available')}</span>
            </SelectItem>

            {/* L2 voices (flat list, no group header) */}
            {l2Voices.length > 0 && (
              <>
                <SelectSeparator />
                {l2Voices.map(v => (
                  <SelectItem key={v.voiceURI} value={v.voiceURI}>
                    <span className="truncate">{v.name}</span>
                    <span className="ml-auto flex-shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
                      {v.lang}
                    </span>
                  </SelectItem>
                ))}
              </>
            )}
          </SelectContent>
        </Select>
      </div>}

      {enhancedLanguage && (
        <GiggyReaderVoicePicker
          key={enhancedLanguage}
          language={enhancedLanguage}
          preview={(onDone, onInterrupted, onLoading, forceSystem) => speak(GIGGY_READER_PREVIEWS[enhancedLanguage], enhancedLanguage, rate, {
            onDone, onInterrupted, onLoading,
          }, forceSystem)}
          stop={stop}
          isSpeaking={isSpeaking}
          locale={l1.code}
        >{rateSlider}</GiggyReaderVoicePicker>
      )}

      {!enhancedReader && rateSlider}

      {/* System voice preview remains in pronunciation settings only. */}
      {!enhancedReader && <div className="space-y-1.5 pt-2 border-t border-border">
        <label className="text-sm font-medium text-muted-foreground">{t('label.test_voice')}</label>
        {isSpeaking ? (
          <button
            onClick={stop}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-2 text-sm font-medium text-destructive transition-colors hover:bg-destructive/20"
          >
            <Square className="h-4 w-4" />
            {t('action.stop')}
          </button>
        ) : (
          <button
            onClick={() => { if (voiceLanguage) speak(getSampleSentence(voiceLanguage), voiceLanguage, rate); }}
            disabled={!voiceLanguage}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-border bg-background px-4 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
          >
            <Volume2 className="h-4 w-4" />
            {t('label.play_pronunciation_for', { language: voiceLanguage ? languageName(voiceLanguage, l1.code) : '' })}
          </button>
        )}
      </div>}
    </div>
  );
}
