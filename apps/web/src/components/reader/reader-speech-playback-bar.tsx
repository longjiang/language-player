'use client';
import { useStudyListening } from '@/lib/study-time';

import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play, Speech, X } from 'lucide-react';
import { readerSpeechLimitMessage, type ReaderPlayback } from '@langplayer/utils';
import { toast } from 'sonner';
import { useT } from '@/hooks/use-t';
import { useNetworkOnline } from '@/hooks/use-network-online';
import { GIGGY_VOICE_CHANGE, getEffectiveGiggyReaderVoice, giggyReaderPlaybackLimited, getGiggyReaderLimitError, giggyReaderPilot } from '@/lib/giggy-reader';
import { VoiceAvatar } from './voice-avatar';
import { useReaderMediaSession } from '@/hooks/use-reader-media-session';

// The general web Button also emits rounded-lg; the shared classname
// helper only concatenates, so CSS order can override rounded-full.
const controlClass = 'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full p-0 text-foreground transition-colors hover:bg-muted active:bg-muted/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50';

export function ReaderSpeechPlaybackBar({ playback, onSettings, onClose, language, mediaControlsEnabled = true }: {
  playback: ReaderPlayback;
  language: string;
  onSettings: () => void;
  onClose?: () => void;
  mediaControlsEnabled?: boolean;
}) {
  const t = useT();
  useStudyListening(language,!!playback.state?.playing&&!playback.audioLoading&&!playback.waiting&&mediaControlsEnabled);
  useReaderMediaSession(playback, {enabled: mediaControlsEnabled, onClose});
  const pressed = useRef<typeof playback.state>(null);
  const enhanced = useNetworkOnline() && giggyReaderPilot(language);
  const [voice, setVoice] = useState(() => enhanced ? getEffectiveGiggyReaderVoice(language) : null);
  const [limited,setLimited]=useState(false);
  const limitNotified=useRef(false);
  useEffect(() => {
    const refresh = () => {setVoice(enhanced ? getEffectiveGiggyReaderVoice(language) : null);setLimited(enhanced&&giggyReaderPlaybackLimited(language));};
    refresh();
    if (!enhanced) return;
    window.addEventListener(GIGGY_VOICE_CHANGE, refresh);
    return () => window.removeEventListener(GIGGY_VOICE_CHANGE, refresh);
  }, [enhanced, language]);
  useEffect(()=>{
    if(limited&&playback.state&&!limitNotified.current) {
      limitNotified.current=true;
      const error=getGiggyReaderLimitError(language),u=error?.usage;
      toast.error(t(readerSpeechLimitMessage(error?.limitReason)),{
        id:"reader-speech-usage-limit", ...u&&error?.limitReason==='account_24h'?{description:t('reader_voice.quota_used',{used:u.used,limit:u.limit})}:{},
      });
    }
    if(!limited)limitNotified.current=false;
  },[limited,playback.state,t,language]);
  if (!playback.state) return null;
  const playing = playback.state.playing;
  const loading = playing && (playback.audioLoading || playback.waiting);
  const move = (direction: -1 | 1) => {
    const expected = pressed.current ?? playback.state;
    pressed.current = null;
    playback.move(direction, false, expected);
  };
  return (
    <div className="pointer-events-auto flex items-center gap-1 rounded-full border border-border bg-card p-1 shadow-lg" role="group" aria-label={t('action.speak')} onClick={event => event.stopPropagation()}>
      <button type="button" className={`${controlClass} ${enhanced && voice ? '' : 'bg-muted'}`} aria-label={t('setting.speech')} title={t('setting.speech')} onClick={onSettings}>{enhanced && voice ? <VoiceAvatar voice={voice} /> : <Speech className="h-5 w-5" />}</button>
      <button type="button" className={controlClass} aria-label={t('action.previous')} title={t('action.previous')} disabled={playback.waiting} onPointerDown={() => { pressed.current = playback.state; }} onPointerCancel={() => { pressed.current = null; }} onClick={() => move(-1)}><ChevronLeft className="h-5 w-5" /></button>
      <button type="button" className={`relative ${controlClass}`} aria-label={t(playing ? 'action.pause' : 'action.play')} aria-busy={loading} title={loading ? t('msg.loading') : t(playing ? 'action.pause' : 'action.play')} onClick={playback.toggle}>
        {loading && <span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-full border-2 border-primary/25 border-t-primary motion-safe:animate-spin" />}
        {playing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
      </button>
      <button type="button" className={controlClass} aria-label={t('action.next')} title={t('action.next')} disabled={playback.waiting} onPointerDown={() => { pressed.current = playback.state; }} onPointerCancel={() => { pressed.current = null; }} onClick={() => move(1)}><ChevronRight className="h-5 w-5" /></button>
      <button type="button" className={controlClass} aria-label={t('action.close')} title={t('action.close')} onClick={onClose ?? playback.close}><X className="h-5 w-5" /></button>
    </div>
  );
}
