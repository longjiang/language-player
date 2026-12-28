import { router } from 'expo-router';
import { isRtlTokenLanguage } from '@/lib/ruby-layout';
import { useLayoutEffect } from 'react';
import { useTranslationAccess } from '@/hooks/use-translation-access';
import { AskAiDialog } from '@/components/AskAiDialog';
import React, { useState, useCallback, useEffect } from 'react';
import {
  View, Text, Modal, ActivityIndicator, Alert, Platform,
} from 'react-native';
import { MenuView } from '@/components/ui/menu-view';
import { Pressable } from '@/components/ui/pressable';
import { Button } from '@/components/ui/button';
import * as Clipboard from 'expo-clipboard';
import { useLanguage } from '@/contexts/LanguageContext';
import { useT } from '@/hooks/use-t';
import { StandaloneTextSpeech, claimStandaloneTextSpeech, releaseStandaloneTextSpeech, dismissStandaloneTextSpeech } from '@/components/reader/StandaloneTextSpeech';
import { PYTHON_API_URL } from '@/lib/api-url';
import { renderInlineMarkdown } from '@/lib/inline-markdown';
import { AiExplanation } from '@/components/dictionary/AiExplanation';
import {
  TEXT_ACTION_ASK_AI_PRESETS,
  TEXT_ACTION_ASK_AI_INITIAL_PRESET,
} from '@langplayer/utils';
import { ICON_MUTED, ICON_PRIMARY } from '@/lib/theme-colors';
import { MoreVertical, X } from 'lucide-react-native';
import { useSettingsContext } from '@/contexts/SettingsContext';
import { ZOOM_TO_REM } from '@/lib/text-scale';
import {
  ACTION_TRIGGER_DEFAULT_LEADING,
  ACTION_TRIGGER_SIZE_PX,
  actionTriggerBoxPx,
  actionTriggerFontPx,
  actionTriggerIconPx,
} from '@langplayer/utils';

interface TextActionMenuProps {
  /** Plain text content to act on. */
  text: string;
  /** Target language code for TTS + API calls. */
  l2Code: string;
  /** Native language code for translation target. Falls back to l1.code. */
  l1Code?: string;
  /** Surrounding context for AI explanation (full paragraph, etc.). */
  context?: string;
  /** Extra classes for the content row wrapper. */
  className?: string;
  /** Centers children in the full width and overlays the action button on the
   *  right — used for centered single-line subtitles. Default false. */
  centered?: boolean;
  /** Measure the content before shrinking it to leave space for the trigger.
   * A flex-1 child collapses inside a max-width-only dialogue bubble. */
  fitContent?: boolean;
  /** Extra multiplier on top of the user's zoom for the ⋮ trigger's size.
   *  Must match the `textScale` the adjacent tokenized text renders with
   *  (1.33 for single-line subtitles — SPEC-051's only non-default value);
   *  default 1. */
  triggerTextScale?: number;
  /** Hide the Speak action (AI Chat narration is scene text, never spoken). */
  hideSpeak?: boolean;
  onReaderSpeak?: () => void;
  children: React.ReactNode;
}

type ActionKind = 'explain' | 'translate';

/**
 * Action menu for text blocks — copy, speak (TTS), AI explain, translate.
 *
 * Renders children (text content) with a ⋮ button beside them. On press,
 * opens a bottom sheet (via ContextMenu) with the available actions.
 * AI explain and translate open their own result modals.
 */
export function TextActionMenu(props: TextActionMenuProps) {
  const { text, l2Code, l1Code, className, centered = false, fitContent = false, triggerTextScale = 1, hideSpeak = false, children } = props;
  const sourceDir = isRtlTokenLanguage(l2Code) ? 'rtl' : 'ltr';
  const { l1Lang } = useLanguage();
  const { ownerId, fetcher } = useTranslationAccess('text-action');
  const effectiveL1 = l1Code ?? l1Lang.code;
  const t = useT();
  // ── Trigger geometry (shared rule, see @langplayer/utils/action-trigger) ──
  // The ⋮ trigger scales with the adjacent L2 text: the icon is the text's
  // rendered font size and the tap box spans one line pitch (font × leading),
  // so the icon centers vertically on the first line at any zoom/leading.
  // No `mt-1` — the box top edge IS the first line's top edge.
  const { tokenizedText: triggerTokenSettings } = useSettingsContext();
  const triggerFontPx = actionTriggerFontPx(ZOOM_TO_REM[triggerTokenSettings.zoom] ?? 1, triggerTextScale);
  const triggerBoxPx = actionTriggerBoxPx(triggerFontPx, triggerTokenSettings.leading ?? ACTION_TRIGGER_DEFAULT_LEADING);
  const triggerIconPx = actionTriggerIconPx(triggerFontPx);
  const [standalone,setStandalone]=useState<{text:string;language:string}|null>(null);
  const isSpeaking=standalone?.text===text&&standalone.language===l2Code;
  const closeSpeech=useCallback(()=>{setStandalone(null);releaseStandaloneTextSpeech(closeSpeech);},[]);
  useEffect(()=>()=>closeSpeech(),[text,l2Code,closeSpeech]);

  const [activeAction, setActiveAction] = useState<ActionKind | null>(null);
  const [translateResult, setTranslateResult] = useState<string | null>(null);
  const [translateLoading, setTranslateLoading] = useState(false);
  const [translateError, setTranslateError] = useState<string | null>(null);
  /** "Ask AI" (the shared AiExplanation chat) open for this text block. */
  const [askAiOpen, setAskAiOpen] = useState(false);
  const translationAbort = React.useRef<AbortController | null>(null);
  useLayoutEffect(() => {
    setTranslateResult(null); setTranslateLoading(false); setTranslateError(null);
    return () => translationAbort.current?.abort();
  }, [ownerId, text, l2Code, effectiveL1]);

  const closeAction = useCallback(() => {
    translationAbort.current?.abort();
    setTranslateLoading(false);
    setActiveAction(null);
    setTranslateResult(null);
    setTranslateError(null);
  }, []);

  // ── Menu actions ──

  const handleCopy = useCallback(async () => {
    await Clipboard.setStringAsync(text);
    Alert.alert(t('msg.copy_success'));
  }, [text, t]);

  const handleSpeak = useCallback(() => {
    if(props.onReaderSpeak){dismissStandaloneTextSpeech();props.onReaderSpeak();return;}
    if(isSpeaking){closeSpeech();return;}
    if(!text.trim())return;
    claimStandaloneTextSpeech(closeSpeech);
    setStandalone({text,language:l2Code});
  },[props.onReaderSpeak,isSpeaking,closeSpeech,text,l2Code]);

  const handleTranslate = useCallback(async () => {
    if (!ownerId) { Alert.alert(t('msg.log_in_to_continue'), undefined, [{text:t('action.cancel'),style:'cancel'},{text:t('action.log_in'),onPress:()=>router.push('/login')}]); return; }
    translationAbort.current?.abort();
    const controller = new AbortController();
    translationAbort.current = controller;
    setActiveAction('translate');
    setTranslateLoading(true);
    setTranslateResult(null);
    setTranslateError(null);
    try {
      const res = await fetcher(`${PYTHON_API_URL}/translate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, l1: effectiveL1, l2: l2Code }),
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (res.status === 401) { setTranslateError(t('msg.log_in_to_continue')); return; }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const raw = data?.translated_text ?? data?.translation ?? data?.text;
      if (controller.signal.aborted) return;
      setTranslateResult(raw ?? (typeof data === 'string' ? data : JSON.stringify(data).slice(0, 200)));
    } catch (err: any) {
      if (!controller.signal.aborted) setTranslateError(err?.message ?? t('error.occurred'));
    } finally {
      if (!controller.signal.aborted) setTranslateLoading(false);
    }
  }, [text, l2Code, effectiveL1, t, ownerId, fetcher]);

  // ── Build native UIMenu actions ──
  // iOS SF Symbol per item (Android PopupMenu renders text-only). `imageColor`
  // must be set or New-Arch iOS 26 tints the icon transparent (see
  // ChannelActionsMenu for the react-native-menu#1034/#1200 workaround).

  const sf = (name: string) => (Platform.OS === 'ios' ? name : undefined);

  const actions = [
    {
      id: 'copy',
      title: t('action.copy'),
      image: sf('doc.on.doc'),
      imageColor: ICON_PRIMARY,
    },
    ...(hideSpeak
      ? []
      : [{
          id: 'speak',
          title: isSpeaking ? t('action.stop') : t('action.speak'),
          image: sf(isSpeaking ? 'stop.fill' : 'speaker.wave.2'),
          imageColor: ICON_PRIMARY,
        }]),
    {
      id: 'explain',
      title: t('action.let_ai_explain'),
      image: sf('sparkles'),
      imageColor: ICON_PRIMARY,
    },
    {
      id: 'translate',
      title: t('action.translation'),
      image: sf('character.bubble'),
      imageColor: ICON_PRIMARY,
    },
  ];

  const handleAction = useCallback(
    (event: string) => {
      switch (event) {
        case 'copy':
          void handleCopy();
          break;
        case 'speak':
          handleSpeak();
          break;
        case 'explain':
          setAskAiOpen(true);
          break;
        case 'translate':
          void handleTranslate();
          break;
      }
    },
    [handleCopy, handleSpeak, handleTranslate],
  );

  const menu = (
    <MenuView
      onPressAction={({ nativeEvent }) => handleAction(nativeEvent.event)}
      actions={actions}
    >
      <Pressable
        className="items-center justify-center rounded-md active:bg-muted"
        style={{ width: ACTION_TRIGGER_SIZE_PX, height: triggerBoxPx }}
        hitSlop={6}
        accessibilityRole="button"
      >
        <MoreVertical size={triggerIconPx} color={ICON_MUTED} />
      </Pressable>
    </MenuView>
  );

  return (
    <>
      {/* Content row with action button */}
      <View style={{ direction: sourceDir }} className={`gap-1 ${centered ? 'relative flex-col items-stretch' : 'flex-row items-start'} ${className ?? ''}`}>
        <View style={centered ? { paddingEnd: 32 } : undefined} className={centered ? 'w-full' : fitContent ? 'shrink items-start' : 'flex-1 min-w-0'}>
          {/* as any: @types/react ReactNode includes bigint; RN's View expects RN's ReactNode (excludes it).
              This is the standard workaround for the type mismatch in RN projects with @types/react installed. */}
          {children as any}
        </View>
        {centered ? (
          <View className="absolute top-0" style={{ end: 0 }}>{menu}</View>
        ) : (
          menu
        )}
      </View>

      {isSpeaking && standalone && <StandaloneTextSpeech text={standalone.text} language={standalone.language} onClose={closeSpeech}/>}

      {/* ── "Ask AI" Modal — the shared AiExplanation chat (the "Let DeepSeek
          Explain" component used everywhere else), auto-streaming a concise
          explanation and preloading the summarize / difficult expressions /
          grammar points presets. ── */}
      {askAiOpen && (
        <AskAiDialog open onClose={() => setAskAiOpen(false)} heading={t('action.let_ai_explain')}>
          <AiExplanation
            keyboardAwareParent
            word={text}
            contextText={undefined}
            contextForm={undefined}
            entryFound={true}
            autoLoad
            followUpPresets={TEXT_ACTION_ASK_AI_PRESETS}
            initialPreset={TEXT_ACTION_ASK_AI_INITIAL_PRESET}
            readerContent={{
              text,
              page: text,
              chapter: null,
              bookUpToChapter: null,
            }}
          />
        </AskAiDialog>
      )}

      {/* ── Translate Result Modal ── */}
      <Modal
        visible={activeAction === 'translate' && (!!translateResult || translateLoading || !!translateError)}
        transparent
        animationType="fade"
        onRequestClose={closeAction}
      >
        <Pressable className="flex-1 bg-black/50 justify-center px-4" onPress={closeAction}>
          <Pressable
            onPress={() => {}}
            className="rounded-xl bg-card p-5"
          >
            <View className="mb-3 flex-row items-center justify-between">
              <Text className="text-sm font-semibold text-foreground">
                {t('action.translation')}
              </Text>
              <Button onPress={closeAction} variant="ghost" size="icon">
                <X size={16} color={ICON_MUTED} />
              </Button>
            </View>
            {translateLoading ? (
              <ActivityIndicator size="small" color={ICON_MUTED} />
            ) : translateError ? (
              <Text className="text-sm text-destructive">{translateError}</Text>
            ) : (
              <Text className="text-sm leading-relaxed text-foreground">
                {renderInlineMarkdown(translateResult ?? '')}
              </Text>
            )}
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}
