'use client';
import { useTranslationOwner } from '@/hooks/use-translation-owner';
import { authenticatedTranslationFetch } from '@/lib/authenticated-fetch';
import { useRouter } from 'next/navigation';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useLanguage } from '@/providers/language-provider';
import { useT } from '@/hooks/use-t';
import { useTextScale } from '@/hooks/use-text-scale';
import { languageName } from '@/lib/language-data';
import { log, logwarn } from '@/lib/logger';
import { copyText } from '@/lib/clipboard';
import { useStreamingExplanation } from '@langplayer/api-client';
import { buildExplainBlockPrompt } from '@langplayer/utils';
import { PYTHON_API_URL } from '@/lib/api-url';
import { toast } from 'sonner';

export type TextActionKind = 'copy' | 'speak' | 'explain' | 'translate';

export interface UseTextActionsOptions {
  /** The text the actions operate on (a block/line, or a selected substring). */
  text: string;
  /** Target language code for TTS + API calls. */
  l2Code: string;
  /** Native language code for the translation target. */
  l1Code?: string;
  /** Surrounding context for the AI explanation (full paragraph, previous lines, etc.). */
  context?: string;
}

/**
 * Shared copy / AI-explain / translate logic for TextActionMenu
 * (the per-block ⋯ menu).
 */
export function useTextActions({ text, l2Code, l1Code, context }: UseTextActionsOptions) {
  const { l1 } = useLanguage();
  const ownerId=useTranslationOwner();
  const router=useRouter();
  const translateAbort=useRef<AbortController|null>(null);
  const effectiveL1 = l1Code ?? l1.code;
  const t = useT();
  const textZoomFactor = useTextScale();
  const {
    text: explainText,
    error: explainError,
    loading: explainLoading,
    stream: streamExplain,
    reset: resetExplain,
  } = useStreamingExplanation();
  const [activeAction, setActiveAction] = useState<TextActionKind | null>(null);
  const [translateText, setTranslateText] = useState<string | null>(null);
  const [translateError, setTranslateError] = useState<string | null>(null);
  const [translationOwner,setTranslationOwner]=useState(ownerId);
  useEffect(()=>{translateAbort.current?.abort();setTranslationOwner(ownerId);setTranslateText(null);setTranslateError(null);setActiveAction(current=>current==='translate'?null:current);return()=>translateAbort.current?.abort();},[ownerId,text,l2Code,effectiveL1]);

  const close = useCallback(() => {
    setActiveAction(null);
  }, []);

  const resetTranslate = useCallback(() => {
    setTranslateText(null);
    setTranslateError(null);
  }, []);

  const handleCopy = useCallback(async () => {
    const ok = await copyText(text);
    if (ok) {
      toast.success(t('msg.copy_success'));
    } else {
      logwarn('Clipboard write failed', { chars: text.length });
      toast.error(t('error.something_went_wrong'));
    }
    close();
  }, [text, t, close]);

  const handleExplain = useCallback(() => {
    setActiveAction('explain');
    // Shared assembly (>web + mobile): numbered breakdown list + backtick item +
    // context/text labels. Includes the backtick instruction so the AI output
    // renders as interactive tokenized text.
    const prompt = buildExplainBlockPrompt({
      templates: {
        header: t('prompt.explain_block_header'),
        item1: t('prompt.explain_block_item1'),
        item2: t('prompt.explain_block_item2'),
        ticks: t('prompt.explain_ticks'),
        contextLabel: t('prompt.explain_context_label'),
        textLabel: t('prompt.explain_text_label'),
      },
      l2Code,
      l1Name: l1.name,
      l2Name: languageName(l2Code, effectiveL1),
      context,
      text,
    });
    log('AI explain stream start', { l2Code, chars: prompt.length });
    streamExplain(prompt);
  }, [text, l2Code, effectiveL1, context, l1.name, t, streamExplain]);

  const handleTranslate = useCallback(async () => {
    if(!ownerId){toast(t('action.sign_in'),{action:{label:t('action.sign_in'),onClick:()=>router.push('/login?callbackUrl='+encodeURIComponent(window.location.pathname+window.location.search))}});return;}
    translateAbort.current?.abort();
    const controller=new AbortController();translateAbort.current=controller;
    setActiveAction('translate');
    setTranslateText(null);
    setTranslateError(null);
    try {
      const res = await authenticatedTranslationFetch(ownerId,`${PYTHON_API_URL}/translate`, {
        signal:controller.signal,
        method: 'POST',
        headers: { 'Content-Type': 'application/json','X-LP-Surface':'text-action' },
        body: JSON.stringify({ text, l1: effectiveL1, l2: l2Code }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if(controller.signal.aborted)return;
      const translated=data?.translated_text;
      if(typeof translated!=='string'||!translated.trim()||translated===text)throw new Error(t('error.loading_failed'));
      setTranslateText(translated);
    } catch (err: any) {
      if(!controller.signal.aborted)setTranslateError(err?.message ?? t('error.occurred'));
    }
  }, [text, l2Code, effectiveL1, t,ownerId,router]);

  const wasLoadingRef = useRef(false);
  useEffect(() => {
    if (explainLoading) {
      wasLoadingRef.current = true;
      return;
    }
    if (wasLoadingRef.current) {
      log('AI explain stream finished', { chars: explainText.length, error: explainError ?? undefined });
      wasLoadingRef.current = false;
    }
  }, [explainLoading, explainText, explainError]);

  return {
    activeAction,
    close,
    resetTranslate,
    handleCopy,
    handleExplain,
    handleTranslate,
    explainText,
    explainError,
    explainLoading,
    resetExplain,
    translateText:ownerId&&translationOwner===ownerId?translateText:null,
    translateError:ownerId&&translationOwner===ownerId?translateError:null,
    textZoomFactor,
  };
}
