'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useReaderPlayback, readerSpeechSentences } from '@langplayer/utils';
import { useSpeech } from '@/hooks/use-speech';
import { useT } from '@/hooks/use-t';
import { useLanguage } from '@/providers/language-provider';
import { giggyReaderPilot } from '@/lib/giggy-reader';
import { VoicePicker } from '@/components/voice-picker';
import { useNetworkOnline } from '@/hooks/use-network-online';
import { useVoiceLabels } from '@/components/giggy-reader-voice-picker';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ReaderSpeechPlaybackBar } from './reader-speech-playback-bar';

let activeClose: (() => void) | null = null;

export function claimStandaloneTextSpeech(close: () => void) {
  if (activeClose !== close) activeClose?.();
  activeClose = close;
}
export function releaseStandaloneTextSpeech(close: () => void) {
  if (activeClose === close) activeClose = null;
}
export function dismissStandaloneTextSpeech() {
  activeClose?.();
  activeClose = null;
}

/** Reuses the reader's sentence controller for a review, corpus or subtitle block.
 * No navigation beyond the submitted block and no additional auto-read on change.
 */
export function StandaloneTextSpeech({ text, language, anchor, onClose }: {
  text: string; language: string; anchor: HTMLElement | null; onClose: () => void;
}) {
  const t = useT();
  const { l1 } = useLanguage();
  const speech = useSpeech(language);
  const playback = useReaderPlayback(speech.speak, speech.stop, language);
  const { updatePage, start, detach, close } = playback;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const online = useNetworkOnline();
  const enhanced = online && giggyReaderPilot(language);
  const localize = useVoiceLabels(settingsOpen && enhanced ? ['Continuous reading'] : [], l1.code);
  const blocks = useMemo(() => readerSpeechSentences('standalone', text), [text]);
  const hadState = useRef(false);
  useEffect(() => {
    if (!blocks.length) { onClose(); return; }
    updatePage({ page: 1, ready: true, blocks });
    start(blocks[0]!.id);
    return () => detach();
  }, [blocks, updatePage, start, detach, onClose]);
  useEffect(() => {
    if (playback.state) hadState.current = true;
    else if (hadState.current) onClose();
  }, [playback.state, onClose]);

  if (!playback.state || typeof document === 'undefined') return null;
  // Keep controls in the same focus scope for dictionary-dialog context speech.
  const modal = anchor?.closest('[data-slot="dialog-content"], [data-slot="popover-content"]');
  const portalTarget = modal ?? document.body;
  return (
    <>
      {createPortal(
        <div className={`${modal ? 'absolute bottom-3' : 'fixed bottom-24'} inset-x-0 z-[60] flex justify-center pointer-events-none`}>
          <ReaderSpeechPlaybackBar language={language} playback={playback} onSettings={() => { playback.pause(); setSettingsOpen(true); }}
            onClose={() => { close(); onClose(); }} />
        </div>,
        portalTarget,
      )}
      <Dialog open={settingsOpen} onOpenChange={open => {
        if (open) playback.pause();
        else speech.stop();
        setSettingsOpen(open);
      }}>
        <DialogContent className="min-w-0 grid-cols-[minmax(0,1fr)] max-h-[calc(100dvh-2rem)] overflow-y-auto">
          <DialogHeader><DialogTitle>{enhanced ? localize('Continuous reading') : t('setting.speech')}</DialogTitle></DialogHeader>
          <VoicePicker scope="reader" languageCode={language} />
        </DialogContent>
      </Dialog>
    </>
  );
}
