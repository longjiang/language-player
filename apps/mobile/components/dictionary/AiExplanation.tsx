import { useTranslationAccess } from '@/hooks/use-translation-access';
import { parseContextLemma, parseContextLemmaPos, contextualLemmaInstruction, contextualLemmaDisplayText } from '@langplayer/utils';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, ActivityIndicator, TextInput, KeyboardAvoidingView, Platform } from 'react-native';
import { Pressable } from '@/components/ui/pressable';
import { Button, buttonTextClass } from '@/components/ui/button';
import * as Clipboard from 'expo-clipboard';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSubscription } from '@/contexts/SubscriptionContext';
import { useSettingsContext } from '@/contexts/SettingsContext';
import { useStreamingExplanation, type StreamDiagnostics, type StreamHistoryTurn } from '@langplayer/api-client';
import { useLanguage } from '@/contexts/LanguageContext';
import { useT } from '@/hooks/use-t';
import { MarkdownExplanation } from '@/components/dictionary/MarkdownExplanation';
import { ProBanner } from '@/components/pro-banner';
import { ErrorNotice } from '@/components/ui/error-notice';
import { localizedError } from '@/lib/errors';
import { PYTHON_API_URL } from '@/lib/api-url';
import { log, logwarn, askAiLogger } from '@/lib/logger';
import { baseCode, parseSubsL2, findMatchLine, parseNotes, durationToSeconds, AI_EXAMPLES_LIMIT, subtitleExampleFallback, buildAiExamplesPayload, buildAiExamplesPrompt, parseAiExamplesResponse, buildWordExplainPrompt, buildAiChatHistory, buildFreeFormPrompt, presetKey, splitAiQuotes, normalizeQuoteBlocks, READER_AI_QUOTE_INSTRUCTION, READER_AI_SUMMARY_INSTRUCTION, READER_AI_CONTEXT_WARN_MAX, VIDEO_AI_TIMESTAMP_INSTRUCTION, VIDEO_AI_CONCISE_ITEMS_INSTRUCTION, parseTimestampToken, formatTimestamp, type AiFollowUpPreset, type AiVideoExampleData, type ReaderAiContent } from '@langplayer/utils';
import type { SubtitleLine, SubsSearchVideo } from '@langplayer/shared';
import { SubsSearchRow, type SubsSearchRowSegment } from '@/components/video/SubsSearchRow';
import { SubsSearchPlaybackModal } from '@/components/video/SubsSearchPlaybackModal';
import { useDemandTranslations } from '@/hooks/use-demand-translations';
import {useMeasuredTranslationRows} from '@/components/TranslationDemandViewport';
import { Sparkles, RefreshCw, Copy, Check, Send, Quote, ChevronRight } from 'lucide-react-native';
import { ICON_MUTED, ICON_PRIMARY } from '@/lib/theme-colors';

/** The chat transcript entry. `examples` carries the LLM's video-example picks
 *  (`AiVideoExampleData`, shared with web via `@langplayer/utils` so the history
 *  serializes identically on both platforms — SPEC-035). */
interface ChatMessage {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  /** Translated label shown in the user bubble (follow-up buttons only). */
  label?: string;
  /** The exact prompt that produced this assistant message (for regenerate). */
  prompt?: string;
  /** AI-selected video examples ("Examples from Videos" follow-up): rendered
   *  as subs-search-style chips, each followed by the explanation. */
  examples?: AiVideoExampleData[];
  /** The usage pattern the LLM identified for the examples above (L1 heading
   *  + L2 syntax pattern), rendered as a sort-by-AI-style group header. */
  pattern?: { heading: string; pattern: string };
  /** True while the "Examples from Videos" follow-up is fetching/analyzing
   *  (non-streaming request — shows a spinner in the assistant bubble). */
  loading?: boolean;
  /** `presetKey()` of the one-tap preset that opened this turn (user bubble).
   *  The used-once-per-transcript state is DERIVED from the live transcript by
   *  scanning for these, so removing a turn (regenerate truncates every turn
   *  after the regenerated one) automatically frees its preset button again. */
  presetKey?: string;
  /** User bubble only, free-form turns: the preloaded reader/video context that
   *  accompanies the question. Stored so regenerate can rebuild `prompt` from
   *  the question the user actually typed instead of reusing one stale request
   *  string. */
  contextPrompt?: string;
}

// ── Subs-search helpers (mirror SubsSearchResults.tsx) ──

function lineHasAnyTerm(line: string, terms: string[]): boolean {
  const lower = line.toLowerCase();
  return terms.some((f) => lower.includes(f.trim().toLowerCase()));
}

/** The first search form that appears in this line (translation highlight). */
function firstMatchingForm(line: string, terms: string[]): string | undefined {
  const lower = line.toLowerCase();
  return terms
    .map((f) => f.trim())
    .filter(Boolean)
    .find((f) => lower.includes(f.toLowerCase()));
}

interface AiExplanationProps {
  /** Already generated for the active contextual AI card; no initial model call. */
  initialExplanation?: string;
  onContextLemma?: (lemma: string, pos?: string) => void;
  /** The word being looked up (surface form). */
  word: string;
  /** The inflected form as it appears in context (may differ from word). */
  contextForm?: string;
  /** The surrounding context sentence. */
  contextText?: string;
  /** Whether a dictionary entry was found (affects prompt wording). */
  entryFound: boolean;
  /** When true, streams immediately without showing a button. */
  autoLoad?: boolean;
  /** Full searchable form list (head + script variants + inflections) — the
   *  same term set the dictionary tabs' subs search uses. When provided, the
   *  "Examples from Videos" follow-up searches all of them so a kana/kanji
   *  (or written-form) mismatch can't zero out the results. Falls back to
   *  head + inflected surface form when omitted (dictionary popup). */
  searchTerms?: string[];
  /** Optional one-tap preset follow-up buttons (prompt templates or the
   *  "Examples from Videos" flow). Defaults to `[]` (no preset buttons — the
   *  card shows only the free-form chat input); pass `DEFAULT_AI_FOLLOW_UPS`
   *  for the dictionary preset set. */
  followUpPresets?: AiFollowUpPreset[];
  /** The enclosing scroll surface keeps the focused composer above the IME. */
  keyboardAwareParent?: boolean;
  /** Reader "Ask AI": content blocks injected into presets that carry a
   *  `contentKey` (e.g. the shared `prompt.summarize`). Ignored by the word /
   *  dictionary path. */
  readerContent?: ReaderAiContent;
  /** Reader "Ask AI": when set (with autoLoad), stream this preset's prompt
   *  instead of the word-explain prompt (e.g. summarize the current page). */
  initialPreset?: AiFollowUpPreset & { kind: 'prompt' };
  /** Reader "Ask AI": render quote chips from `[[original||translation]]`
   *  markers in each assistant reply (requires `onQuotePress`). */
  quoteChips?: boolean;
  /** Reader "Ask AI": fired when a quote chip is tapped (opens reader search). */
  onQuotePress?: (original: string) => void;
  /** Reader / video "Ask AI": open the chat but do NOT auto-stream. The user
   *  must tap a preset button or send a message to get a response (readers and
   *  the video watch-page tab: no pre-loaded default reply). */
  demandMode?: boolean;
  /** Persist the chat transcript under this storage key, restoring it on mount
   *  (e.g. per note, per web page, per book, per video). When omitted the
   *  transcript is ephemeral (current behavior). */
  storageKey?: string;
  /** Video "Ask AI": when set, `[MM:SS]` timestamps in each assistant reply
   *  render as tappable chips that call back with the time in seconds (the
   *  caller seeks the video). Also appends a timestamp-citation instruction to
   *  prompts so the model cites the subtitle timestamps it refers to. */
  onTimestampPress?: (timeSeconds: number) => void;
}

/**
 * "Let DeepSeek Explain" — Pro-only feature for the dictionary popup.
 * Matches web: multi-turn streaming chat with regenerate, copy, a free-form
 * follow-up input, and optional configurable one-tap preset buttons.
 */
/**
 * Persisted Ask-AI chat transcript shape (subset of `ChatMessage` sufficient to
 * rebuild a session — `examples` and transient fields are dropped).
 */
interface PersistedAiMessage {
  role: 'user' | 'assistant';
  text: string;
  label?: string;
  prompt?: string;
  presetKey?: string;
}

async function loadPersistedMessages(storageKey: string): Promise<PersistedAiMessage[]> {
  try {
    const raw = await AsyncStorage.getItem(storageKey);
    if (!raw) {
      askAiLogger.log('session restore: AsyncStorage read — no stored value (empty)', { storageKey });
      return [];
    }
    askAiLogger.log('session restore: AsyncStorage read', {
      storageKey,
      rawLength: raw.length,
      rawPreview: raw.slice(0, 160),
    });
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      askAiLogger.logwarn('session restore: stored value is not an array', { storageKey, typeof: typeof parsed });
      return [];
    }
    const filtered = parsed.filter(
      (m): m is PersistedAiMessage =>
        !!m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string',
    );
    askAiLogger.log('session restore: parsed stored array', {
      storageKey,
      total: parsed.length,
      valid: filtered.length,
    });
    return filtered;
  } catch (err) {
    askAiLogger.logwarn('session restore: read/parse failed', { storageKey, err: String(err) });
    return [];
  }
}

async function savePersistedMessages(storageKey: string, messages: PersistedAiMessage[]): Promise<void> {
  try {
    let serialized: string;
    try {
      serialized = JSON.stringify(messages);
    } catch (err) {
      askAiLogger.logwarn('session save: JSON.stringify failed', { storageKey, err: String(err) });
      return;
    }
    askAiLogger.log('session save: writing to AsyncStorage', {
      storageKey,
      count: messages.length,
      bytes: serialized.length,
      preview: serialized.slice(0, 120),
    });
    await AsyncStorage.setItem(storageKey, serialized);
    askAiLogger.log('session save: AsyncStorage write ok', { storageKey, count: messages.length });
  } catch (err) {
    /* persistence is best-effort */
    askAiLogger.logwarn('session save: AsyncStorage write failed', { storageKey, err: String(err) });
  }
}

async function clearPersistedMessages(storageKey: string): Promise<void> {
  try {
    askAiLogger.log('session clear: AsyncStorage removeItem', { storageKey });
    await AsyncStorage.removeItem(storageKey);
  } catch (err) {
    askAiLogger.logwarn('session clear: removeItem failed', { storageKey, err: String(err) });
  }
}

export function AiExplanation({ initialExplanation, onContextLemma, word, contextForm, contextText, entryFound, autoLoad = false, searchTerms, followUpPresets = [], readerContent, initialPreset, quoteChips = false, onQuotePress, demandMode = false, storageKey, onTimestampPress, keyboardAwareParent = false }: AiExplanationProps) {
  const { isPro, loaded: subLoaded } = useSubscription();
  const { l1Lang, l2Lang } = useLanguage();
  const t = useT();
  const { getL2 } = useSettingsContext();
  // Translation lines are PER-L2 (`l2[code].display.translation`).
  const { ownerId: translationOwner } = useTranslationAccess();
  const showTranslation = !!translationOwner && getL2(baseCode(l2Lang.code)).display.translation;
  const { text: explanation, error, loading, stream, reset } = useStreamingExplanation(
    // SSE-level diagnostics (web parity, SPEC-035): reveals whether an empty
    // assistant bubble came from an empty server response, malformed SSE, an
    // HTTP error, an abort, or something else. `chars === 0` with no error is
    // the signature of a genuinely empty reply — which the server caches (see
    // app_chatgpt.py) unless it is fixed there.
    useCallback(
      (d: StreamDiagnostics) => {
        const base = {
          word,
          chars: d.chars,
          sseLines: d.sseLines,
          parsedChunks: d.parsedChunks,
          skippedPayloads: d.skippedPayloads,
          malformedLines: d.malformedLines,
          sawDone: d.sawDone,
          httpStatus: d.httpStatus,
          durationMs: d.durationMs,
          aborted: d.aborted,
          error: d.error,
        };
        if (d.error) {
          askAiLogger.logwarn('AI explain stream diagnostics (error)', base);
        } else if (d.chars === 0) {
          askAiLogger.logwarn('AI explain stream diagnostics (EMPTY, no error)', base);
        } else {
          askAiLogger.log('AI explain stream diagnostics', base);
        }
      },
      [word],
    ),
    100, // Keep the JS thread available for taps between streamed updates.
  );
  const [showAi, setShowAi] = useState(demandMode);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [streamingId, setStreamingId] = useState<number | null>(null);
  const [freeFormText, setFreeFormText] = useState('');
  /** Presets already spent in the LIVE transcript. Derived (not accumulated in
   *  state) so that regenerating a turn — which drops every turn after it —
   *  automatically makes the presets those dropped turns consumed available
   *  again, instead of leaving permanently dead buttons. */
  const usedPresetKeys = useMemo(
    () => new Set(messages.map((m) => m.presetKey).filter((k): k is string => !!k)),
    [messages],
  );
  /** How many turns the last regenerate removed from the end of the
   *  transcript. Surfaced as a one-line notice so the drop is not silent. */
  const [droppedByRegenerate, setDroppedByRegenerate] = useState(0);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  /** True once the persisted transcript for the current `storageKey` has been
   *  loaded (or determined to be empty). The save effect skips persisting
   *  until this is set, so the initial empty `messages` array can never
   *  overwrite a stored transcript before the async restore settles (which
   *  would race the `AsyncStorage` read and wipe the session). */
  const [restoreComplete, setRestoreComplete] = useState(false);
  const messageIdRef = useRef(0);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** One-shot guard for the automatic first stream. Without it the guarding
   *  condition has to be a piece of state (`messages.length === 0`), and an
   *  effect re-run that happens while that state is still empty starts a
   *  SECOND stream — whose start aborts the first, permanently stranding the
   *  first (empty) assistant bubble on screen. Web fixed the same bug
   *  (SPEC-035); this is the mobile half.
   *  Reset on unmount and when the looked-up word changes, so a remount /
   *  re-target can auto-fetch again instead of showing nothing. */
  const initialStreamStartedRef = useRef(false);
  const seededExplanationRef = useRef<string | null>(null);
  /** Id of the newest empty assistant placeholder. A retry — or the re-run of
   *  the automatic stream after an abort — reuses it instead of appending a
   *  second empty bubble. */
  const emptyAssistantIdRef = useRef<number | null>(null);
  /** The word the live transcript belongs to (see the word-change reset). */
  const prevWordRef = useRef(word);
  /** Empty assistant bubbles already reported, so one per render pass is
   *  logged instead of one per re-render. */
  const loggedEmptyBubbleRef = useRef<Set<number>>(new Set());

  // ── Persisted session (storageKey) ─────────────────────────────────────────
  // When a storageKey is supplied (per note / web page / book / video), the
  // transcript is persisted so the chat survives navigation. Restored on
  // mount / storage-key change; saved on every message change.
  useEffect(() => {
    if (!storageKey) {
      askAiLogger.log('session restore: no storageKey — transcript is ephemeral');
      setRestoreComplete(false);
      return;
    }
    // Re-arm the save gate for this storage key: the transcript must be fully
    // loaded before we allow any write (see `restoreComplete`).
    setRestoreComplete(false);
    let cancelled = false;
    askAiLogger.log('session restore: storageKey present, restoring messages', {
      storageKey,
      currentMessages: messages.length,
    });
    (async () => {
      const saved = await loadPersistedMessages(storageKey);
      if (cancelled) {
        askAiLogger.log('session restore: cancelled after async read', { storageKey });
        return;
      }
      const restored: ChatMessage[] = saved.map((m, i) => ({
        id: i,
        role: m.role,
        text: m.text,
        label: m.label,
        prompt: m.prompt,
        presetKey: m.presetKey,
      }));
      messageIdRef.current = restored.length;
      setMessages(restored);
      setStreamingId(null);
      setDroppedByRegenerate(0);
      reset();
      setRestoreComplete(true);
      // The automatic first stream is allowed only when the session turned out
      // to be empty — a restored transcript is the answer, and re-streaming
      // over it would discard what the user had.
      initialStreamStartedRef.current = restored.length > 0;
      // A restored transcript that ends in an empty assistant turn still owns
      // that placeholder, so a retry reuses it instead of stacking a new bubble.
      const restoredLast = restored[restored.length - 1];
      emptyAssistantIdRef.current =
        restoredLast && restoredLast.role === 'assistant' && !restoredLast.text
          ? restoredLast.id
          : null;
      askAiLogger.log('session restore: restored messages into state', {
        storageKey,
        restoredCount: restored.length,
        restoredRoles: restored.map((m) => m.role),
        restoreComplete: true,
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [storageKey, reset]);

  useEffect(() => {
    if (!storageKey) return;
    // GATE: never persist the initial empty `messages` over a stored
    // transcript. `restoreComplete` is false until the async restore has
    // loaded the current storageKey, so the mount-time save (messages = [])
    // is skipped instead of writing `[]` to storage and racing the restore
    // read.
    if (!restoreComplete) {
      askAiLogger.log('session save: skipped (restore not complete)', {
        storageKey,
        restoreComplete,
        inMemoryCount: messages.length,
      });
      return;
    }
    // Save the question immediately and the answer once the final text
    // has been mirrored into messages. Avoid serializing every partial reply.
    if (streamingId !== null && messages.some(m => m.id === streamingId && m.text)) return;
    // Persist only role/text/label — NOT `prompt`, which embeds the full
    // text/book context for content-carrying turns and would blow the storage
    // quota on a large book, silently failing to save. Regenerate is hidden
    // for restored turns (they have no prompt).
    const persisted = messages
      .filter((m) => (m.role === 'user' ? !!(m.text || m.label) : !!m.text))
      .map((m) => ({ role: m.role, text: m.text, label: m.label }));
    askAiLogger.log('session save: effect fired', {
      storageKey,
      restoreComplete,
      inMemoryCount: messages.length,
      persistedCount: persisted.length,
    });
    void savePersistedMessages(storageKey, persisted);
  }, [messages, storageKey, restoreComplete, streamingId]);

  /** Clear the persisted transcript (and drop the stored copy). */
  const handleClear = useCallback(() => {
    seededExplanationRef.current = null;
    setMessages([]);
    setStreamingId(null);
    setDroppedByRegenerate(0);
    setFreeFormText('');
    setRestoreComplete(true);
    // The transcript is gone, so the automatic first stream may run again and
    // there is no placeholder left to reuse.
    initialStreamStartedRef.current = false;
    emptyAssistantIdRef.current = null;
    loggedEmptyBubbleRef.current = new Set();
    askAiLogger.log('session clear: user cleared the chat', { storageKey });
    if (storageKey) {
      askAiLogger.log('session clear: clearing persisted messages', { storageKey });
      void clearPersistedMessages(storageKey);
    }
    reset();
  }, [storageKey, reset]);

  // ── "Examples from Videos" player modal state ──
  // The shared SubsSearchPlaybackModal (the same modal the subs-search results
  // rows open) renders the player; this component only tracks which example
  // chip is open. Opened by tapping an example chip in the AI chat.
  const [examplePlayerIndex, setExamplePlayerIndex] = useState<number | null>(null);

  // Open the shared playback modal on the tapped example chip's video.
  const openExamplePlayer = useCallback((index: number) => {
    setExamplePlayerIndex(index);
  }, []);

  const l1NameRef = useRef(l1Lang.name);
  const l2NameRef = useRef(l2Lang.name);
  const l2CodeRef = useRef(l2Lang.code);
  l1NameRef.current = l1Lang.name;
  l2NameRef.current = l2Lang.name;
  l2CodeRef.current = l2Lang.code;

  const appendMessage = useCallback((message: Omit<ChatMessage, 'id'>) => {
    const id = messageIdRef.current++;
    setMessages((prev) => [...prev, { ...message, id }]);
    if (message.role === 'assistant' && !message.text) {
      emptyAssistantIdRef.current = id;
    }
    return id;
  }, []);

  const updateMessage = useCallback((id: number, patch: Partial<ChatMessage>) => {
    setMessages((prev) =>
      prev.map((m) => {
        if (m.id !== id) return m;
        const next = { ...m, ...patch };
        // Keep the empty-placeholder pointer in step with the transcript, so a
        // bubble that never received text stays reusable and one that did is
        // never reused.
        if (next.role === 'assistant') {
          if (next.text) {
            if (emptyAssistantIdRef.current === id) emptyAssistantIdRef.current = null;
          } else {
            emptyAssistantIdRef.current = id;
          }
        }
        return next;
      }),
    );
  }, []);

  const includeContextLemma = Boolean(onContextLemma);
  const buildPrompt = useCallback((): string => {
    const l2Name = l2NameRef.current;
    const code = l2CodeRef.current;

    // Shared assembly (SPEC-035) — identical to web: strips trailing context
    // punctuation, picks the context-form/context/plain template, appends the
    // morphology instruction for non-inflecting L2s, and appends the backtick
    // instruction.
    return buildWordExplainPrompt({
      templates: {
        contextForm: t('prompt.explain_word_context_form'),
        context: t('prompt.explain_word_context'),
        plain: t('prompt.explain_word'),
        morphology: t('prompt.explain_morphology'),
        ticks: t('prompt.explain_ticks'),
      },
      l2Name,
      word,
      contextForm,
      context: contextText,
      l2Code: code,
    }) + (includeContextLemma && contextText ? contextualLemmaInstruction : "");
  }, [t, word, contextText, contextForm, includeContextLemma]);

  const buildPresetPrompt = useCallback((preset: AiFollowUpPreset & { kind: 'prompt' }): string => {
    const l1Name = l1NameRef.current;
    const l2Name = l2NameRef.current;
    // Strip trailing punctuation from context to avoid doubled periods.
    const cleanContext = contextText ? contextText.replace(/[.。！!？?…]+$/, '') : undefined;
    // Reader "Ask AI": inject the preset's named content block into the prompt.
    const contentKey = preset.contentKey;
    const text = contentKey ? (readerContent?.[contentKey] ?? '') : '';
    // Resolve the preset's prompt template with every known param. Empty-string
    // fallbacks keep next-intl from throwing on an unbound placeholder when a
    // template references {context}/{contextForm} but none is on hand.
    const body = t(preset.promptKey, {
      l1Name,
      l2Name,
      word,
      context: cleanContext ?? '',
      contextForm: contextForm ?? '',
      ...(contentKey ? { text } : {}),
    });
    // Content-based presets (reader summaries / text analyses) are prose in
    // the target language, not interactive L2 spans — skip the backtick
    // formatting instruction. Summary-shaped presets append the summary
    // instruction; the quote-chip instruction is appended only when the chat
    // renders quote chips (reader surfaces). A non-quoting content preset
    // (tokenized-text analyses) appends the backtick instruction instead so
    // L2 terms still render tokenized.
    if (contentKey) {
      const parts = [body];
      // Robust content injection: the preloaded content (subtitle transcript /
      // reader text) must reach the model. The localized template embeds it via
      // {text}, but a stale or truncated message source can drop {text} (the
      // CSV→JSON pipeline used to truncate multi-line template values) — which
      // made the video preset prompts reply "please provide the subtitles".
      // Append the content explicitly when the template did not already
      // substitute it, so the model is never asked to analyze text it was not
      // given. `body.includes(text)` guards against a double-injection when the
      // template DID embed {text}.
      if (text && !body.includes(text)) {
        parts.push(text);
      }
      if (preset.summaryInstruction !== false) parts.push(READER_AI_SUMMARY_INSTRUCTION);
      // Video non-summary presets (difficult expressions / grammar points):
      // the transcript is a long per-line feed, so constrain the model to a
      // curated list (≤20) with no summary intro, instead of explaining every
      // line.
      if (preset.summaryInstruction === false && onTimestampPress) {
        parts.push(VIDEO_AI_CONCISE_ITEMS_INSTRUCTION);
      }
      if (quoteChips) parts.push(READER_AI_QUOTE_INSTRUCTION);
      else if (onTimestampPress) {
        parts.push(VIDEO_AI_TIMESTAMP_INSTRUCTION);
        // Video non-summary presets (difficult expressions / grammar points)
        // list discrete L2 items — wrap them in backticks so they render as
        // interactive tokenized text. Summary-shaped presets stay as prose (a
        // summary is not a set of clickable spans).
        if (preset.summaryInstruction === false) {
          const ticksPrompt = t('prompt.explain_ticks', { l2Name });
          if (ticksPrompt) parts.push(ticksPrompt);
        }
      }
      else {
        const ticksPrompt = t('prompt.explain_ticks', { l2Name });
        if (ticksPrompt) parts.push(ticksPrompt);
      }
      return parts.join('\n\n');
    }
    const ticksPrompt = t('prompt.explain_ticks', { l2Name });
    return [body, ticksPrompt].filter(Boolean).join('\n\n');
  }, [t, word, contextText, contextForm, readerContent, quoteChips, onTimestampPress]);

  // Reconstruct the prior conversation as {role, content} turns for the
  // multi-turn endpoint. The walk is shared with web (`buildAiChatHistory` in
  // `@langplayer/utils`, SPEC-035) so the two apps cannot diverge — see that
  // module for why "Examples from Videos" turns are serialized rather than
  // skipped, and why restored turns fall back to the bubble label/text.
  //
  // Passed an explicit length so regenerate can rebuild the history of the
  // turns that SURVIVE its truncation without waiting for a state commit.
  const buildHistory = useCallback(
    (count: number): StreamHistoryTurn[] => {
      const turns = buildAiChatHistory(messages, count);
      // Diagnostic (ARCH-027 `ask-ai` domain): the EXACT turns handed to
      // `stream()` → `POST /chatgpt/stream`. A follow-up that loses the word
      // context is either an empty/partial history here or a server-side drop,
      // and only these values can tell the two apart.
      askAiLogger.log('history built', {
        word,
        walkCount: count,
        transcript: messages.length,
        transcriptRoles: messages.map((m) => m.role),
        transcriptHasText: messages.map((m) => (m.text ?? '').length > 0),
        transcriptHasPrompt: messages.map((m) => !!m.prompt),
        turnRoles: turns.map((t) => t.role),
        turnChars: turns.map((t) => t.content.length),
        turnPreviews: turns.map((t) => t.content.slice(0, 80)),
      });
      return turns;
    },
    [messages, word],
  );

  const startStream = useCallback((prompt: string, options?: { regenerate?: boolean; messages?: StreamHistoryTurn[] }) => {
    const aiId = appendMessage({ role: 'assistant', text: '', prompt });
    setStreamingId(aiId);
    void stream(prompt, options);
  }, [appendMessage, stream]);

  const fetchExplanation = useCallback(() => {
    // Reader "Ask AI": stream the initial preset instead of the word explain.
    const prompt = initialPreset ? buildPresetPrompt(initialPreset) : buildPrompt();
    if (initialExplanation) {
      if (seededExplanationRef.current === initialExplanation) return;
      seededExplanationRef.current = initialExplanation;
      appendMessage({ role: "assistant", text: initialExplanation, prompt });
      return;
    }
    // Reuse the newest empty assistant placeholder (a retry after a failed or
    // aborted stream) instead of stacking a second empty bubble. Tracked in a
    // ref because an effect re-run reads this with a stale `messages` closure.
    const existingEmptyId = emptyAssistantIdRef.current;
    let targetId: number;
    if (existingEmptyId !== null) {
      targetId = existingEmptyId;
      updateMessage(targetId, { text: '', prompt });
    } else {
      targetId = appendMessage({ role: 'assistant', text: '', prompt });
    }
    setStreamingId(targetId);
    // The initial turn had no prompt logging at all, which left the
    // empty-bubble report undiagnosable: only the follow-up and free-form
    // paths logged what they sent.
    askAiLogger.log('AI explain initial stream start', {
      word,
      targetId,
      reusingEmptyPlaceholder: existingEmptyId !== null,
      initialPresetKey: initialPreset?.promptKey ?? null,
      promptChars: prompt.length,
      prompt,
    });
    void stream(prompt);
  }, [buildPrompt, buildPresetPrompt, initialPreset, word, appendMessage, updateMessage, stream, initialExplanation]);

  /**
   * The request to re-issue when a reply is regenerated.
   *
   * The assistant bubble's stored `.prompt` is already the exact request, with
   * one exception: a free-form turn in the reader/video surfaces wraps the
   * user's typed question in a large preloaded-content preamble. Reusing that
   * frozen string would re-issue a stale copy of the surface; rebuilding it
   * around the question the user actually typed keeps the regenerated turn
   * grounded in the CURRENT content. Falls back to the word-explain prompt for
   * the initial explanation.
   */
  const buildRegeneratePrompt = useCallback(
    (target: ChatMessage, preceding: ChatMessage | undefined): string => {
      const question = preceding?.role === 'user' ? preceding.text : '';
      if (question && preceding?.contextPrompt !== undefined) {
        return buildFreeFormPrompt(question, preceding.contextPrompt, quoteChips, onTimestampPress);
      }
      return target.prompt ?? buildPrompt();
    },
    [buildPrompt, quoteChips, onTimestampPress],
  );

  /**
   * Regenerate a reply: drop every turn after it, then re-stream it with the
   * surviving conversation as context. History is rewritten rather than
   * appended, so the transcript always describes exactly one live branch —
   * leaving later replies would strand answers that no longer follow from
   * their context.
   */
  const handleRegenerate = useCallback((messageId: number) => {
    const index = messages.findIndex((m) => m.id === messageId);
    const target = messages[index];
    if (index < 0 || !target) return;
    const kept = messages.slice(0, index + 1);
    // The prior turns that survive are the regenerated turn's grounding — the
    // original prompt plus every earlier exchange, never a flat re-prompt. The
    // initial explanation stays a single-turn request (no history), exactly as
    // when it was first streamed.
    const history = buildHistory(index);
    const prompt = buildRegeneratePrompt(target, messages[index - 1]);
    setMessages(kept.map((m) => (m.id === messageId ? { ...m, text: '', prompt } : m)));
    setStreamingId(messageId);
    const dropped = messages.length - kept.length;
    setDroppedByRegenerate(dropped);
    log('AI explain stream start (regenerate)', {
      word,
      messageId,
      dropped,
      history: history.length,
      promptRebuilt: prompt !== target.prompt,
    });
    void stream(prompt, { regenerate: true, ...(history.length > 0 ? { messages: history } : {}) });
  }, [messages, buildPrompt, buildHistory, buildRegeneratePrompt, word, stream]);

  // ── "Examples from Videos" follow-up (web parity) ──
  // 1. Search subtitles (limit 50) for the word being explained.
  // 2. Feed a succinct payload (≤3 subtitle lines per video) to the LLM,
  //    along with the context sentence when available.
  // 3. Like the subs-search "Sort by AI" grouping, the LLM identifies the
  //    single usage pattern of the term — the one matching its use in the
  //    context sentence (or the most representative usage without context) —
  //    and replies with strict JSON: { heading, pattern, examples: [...] }.
  // 4. The client maps ids back to the fetched results and renders a
  //    sort-by-AI-style pattern header (L1 heading + L2 syntax pattern) above
  //    the example chips (the same SubsSearchRow component the results list
  //    uses, translations included), each chip followed by the LLM's
  //    explanation of the word's usage in that result.
  const fetchSubsSearch = useCallback(
    async (term: string): Promise<SubsSearchVideo[]> => {
      const res = await fetch(
        `${PYTHON_API_URL}/subs-search?terms=${encodeURIComponent(term)}&l2=${baseCode(l2Lang.code)}&limit=${AI_EXAMPLES_LIMIT}&context=3`,
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data: any = await res.json();
      if (!Array.isArray(data)) throw new Error('invalid subtitle response');
      return data
        .map((v: any) => {
          const lines = parseSubsL2(v.subs_l2 ?? '');
          return {
            id: v.id,
            title: v.title ?? '',
            youtube_id: v.youtube_id,
            subs_l2: lines,
            views: v.views,
            duration: durationToSeconds(v.duration),
            date: v.date,
            category: v.category != null ? Number(v.category) : null,
            tv_show: v.tv_show != null ? Number(v.tv_show) : null,
            notes: parseNotes(v.notes),
            matchLineIndex: findMatchLine(lines, term),
          };
        })
        .filter((v) => v.subs_l2.length > 0 && v.matchLineIndex >= 0);
    },
    [l2Lang.code],
  );

  const handleExamplesFollowUp = useCallback(async (presetKeyValue: string) => {
    appendMessage({ role: 'user', text: '', label: t('title.examples_from_videos'), presetKey: presetKeyValue });
    const aiId = appendMessage({ role: 'assistant', text: '', loading: true });
    const terms =
      searchTerms && searchTerms.length > 0
        ? searchTerms.join(',')
        : (contextForm && contextForm !== word ? `${word},${contextForm}` : word);
    let results: SubsSearchVideo[] | undefined;
    try {
      // Search every known form of the word (head + script variants +
      // inflections) — the same term set the dictionary tabs' subs search
      // uses — so a kana/kanji (or written-form) mismatch can't zero out the
      // results. Falls back to head + inflected surface form when no form
      // list is supplied (dictionary popup). All results (up to
      // AI_EXAMPLES_LIMIT) are passed to the LLM below.
      results = await fetchSubsSearch(terms);
      if (results.length === 0) throw new Error('no subs-search results');

      const l1Name = l1NameRef.current;
      const l2Name = l2NameRef.current;
      const lines = buildAiExamplesPayload(results);
      const prose = t('prompt.subs_ai_examples', {
        n: results.length,
        l2Name,
        term: terms,
      });
      // The context sentence (when available) anchors the LLM's choice of
      // usage pattern to the sense the user is actually looking at.
      const cleanContext = contextText ? contextText.replace(/[.。！!？?…]+$/, '') : undefined;
      const prompt = buildAiExamplesPrompt({
        prose,
        lines,
        l1Name,
        l2Name,
        term: terms,
        context: cleanContext,
      });
      log('AI examples follow-up request', {
        word,
        terms,
        context: cleanContext ?? undefined,
        n: results.length,
        promptChars: prompt.length,
      });

      const res = await fetch(`${PYTHON_API_URL}/chatgpt`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, cache: true }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data: any = await res.json();
      if (data?.status !== 'success' || typeof data.response !== 'string') {
        throw new Error('bad /chatgpt response');
      }
      const parsed = parseAiExamplesResponse(data.response);
      if (!parsed) throw new Error('unparseable AI examples response');

      const byId = new Map(results.map((v) => [v.id, v]));
      const examples: AiVideoExampleData[] = parsed.examples
        .map((e) => {
          const video = byId.get(e.videoId);
          return video ? { video, explanation: e.explanation } : null;
        })
        .filter((e): e is AiVideoExampleData => e !== null);
      if (examples.length === 0) throw new Error('no examples matched to results');

      updateMessage(aiId, {
        text: t('msg.examples_from_videos_intro'),
        pattern: { heading: parsed.heading, pattern: parsed.pattern },
        examples,
        loading: false,
      });
      log('AI examples follow-up applied', {
        word,
        pattern: parsed.heading,
        n: examples.length,
      });
    } catch (err) {
      const examples = subtitleExampleFallback(results ?? [], terms, baseCode(l2Lang.code));
      log('AI examples follow-up fallback', {
        matches: results?.length, displayed: examples.length,
        message: err instanceof Error ? err.message : String(err),
      });
      updateMessage(aiId, {
        text: examples.length ? t('title.examples_from_videos')
          : results ? t('msg.ai_examples_failed') : t('msg.ai_chat_reply_failed'),
        examples: examples.length ? examples : undefined,
        loading: false,
      });
    }
  }, [word, contextForm, contextText, searchTerms, l2Lang.code, t, appendMessage, updateMessage, fetchSubsSearch]);

  const handleFollowUp = useCallback((preset: AiFollowUpPreset) => {
    // Preset buttons are used-once-per-transcript. The used set is DERIVED from
    // the transcript (see `usedPresetKeys`), so tagging the user bubble is all
    // that's needed — and a turn dropped by regenerate frees its button again.
    const key = presetKey(preset);
    if (preset.kind === 'examples') {
      void handleExamplesFollowUp(key);
      return;
    }
    const prompt = buildPresetPrompt(preset);
    // Reuse the buildHistory computed before this follow-up's bubbles are
    // appended — it reconstructs the prior conversation (assistant replies
    // with their prompts), not the turn we're about to start.
    const history = buildHistory(messages.length);
    askAiLogger.log('AI explain follow-up prompt', {
      labelKey: preset.labelKey,
      promptKey: preset.promptKey,
      contentKey: preset.contentKey ?? null,
      readerTextChars: (readerContent?.text ?? '').length,
      promptChars: prompt.length,
      history: history.length,
      promptHasTimestamp: /\[\d{1,2}:\d{2}\]/.test(prompt),
      promptPreview: prompt.slice(0, 400),
    });
    appendMessage({
      role: 'user',
      text: '',
      label: t(preset.labelKey),
      presetKey: key,
    });
    startStream(prompt, { messages: history });
  }, [appendMessage, startStream, buildPresetPrompt, t, handleExamplesFollowUp, buildHistory]);

  const handleSendFreeForm = useCallback((raw: string) => {
    const text = raw.trim();
    if (!text) return;
    setFreeFormText('');
    const history = buildHistory(messages.length);
    // Reader "Ask AI": preload the full text/book as follow-up context so the
    // model grounds the answer in the whole surface, not just the prior turns.
    const contextText = readerContent?.text ?? '';
    const prompt = buildFreeFormPrompt(text, contextText, quoteChips, onTimestampPress);
    askAiLogger.log('AI explain free-form prompt', {
      questionChars: text.length,
      readerTextChars: contextText.length,
      promptChars: prompt.length,
      history: history.length,
      promptHasTimestamp: /\[\d{1,2}:\d{2}\]/.test(prompt),
      promptPreview: prompt.slice(0, 400),
    });
    // Send the typed message as the new user turn; the prior conversation
    // (reconstructed above) grounds it in the word/context already discussed.
    // `contextPrompt` holds the non-question part so regenerate can rebuild the
    // request around the question the user actually typed.
    appendMessage({ role: 'user', text, label: text, prompt, contextPrompt: contextText });
    startStream(prompt, { messages: history });
  }, [startStream, appendMessage, buildHistory, quoteChips, readerContent, onTimestampPress]);

  // Reader Ask-AI: chat messages interleave [[original||translation]] quote
  // markers with prose. `renderInlineQuotes` splits the raw text on those
  // markers and renders each as a full-width BLOCK chip (own row: quote icon
  // on the left, right-chevron on the right) at its position, rather than
  // stripping them out and piling every chip at the bottom. Every marker
  // renders as a chip (the model is asked to quote exactly; a chip whose
  // passage isn't verbatim simply opens a search that finds nothing rather
  // than dropping the quote and leaving a gap). The text is normalized first
  // (normalizeQuoteBlocks) so a marker the model slipped into the middle of a
  // sentence is hoisted onto its own line — the chip never breaks a sentence
  // inline, and the surrounding prose stays readable.
  const renderInlineQuotes = useCallback(
    (raw: string) => {
      const segments = splitAiQuotes(normalizeQuoteBlocks(raw));
      return (
        <View className="gap-1.5">
          {segments.map((seg, i) =>
            seg.type === 'text' ? (
              seg.value.trim().length > 0 ? (
                <Text key={i} className="text-sm leading-relaxed text-foreground">
                  {seg.value.trim()}
                </Text>
              ) : null
            ) : (
              <Pressable
                key={i}
                onPress={() => onQuotePress?.(seg.original)}
                accessibilityLabel={t('action.search')}
                className="flex-row items-center gap-2 rounded-md border border-border bg-muted/60 px-2.5 py-2 active:bg-muted"
              >
                <Quote size={13} color={ICON_MUTED} />
                <View className="min-w-0 flex-1">
                  <Text numberOfLines={1} className="text-xs font-medium text-foreground">
                    {seg.original}
                  </Text>
                  {seg.translation ? (
                    <Text numberOfLines={1} className="text-[11px] text-muted-foreground">
                      {seg.translation}
                    </Text>
                  ) : null}
                </View>
                <ChevronRight size={13} color={ICON_MUTED} />
              </Pressable>
            ),
          )}
        </View>
      );
    },
    [onQuotePress, t],
  );

  /** Video "Ask AI": render `[MM:SS]` timestamps in a reply as inline tappable
   *  chips (nested <Text> so they flow with the prose); tapping seeks. */
  const renderTimestampedText = useCallback(
    (raw: string) => {
      if (onTimestampPress == null) return raw;
      const re = /\[(?:(\d+):)?(\d{1,2}):(\d{2})\]/g;
      const children: React.ReactNode[] = [];
      let last = 0;
      let key = 0;
      let m: RegExpExecArray | null;
      re.lastIndex = 0;
      while ((m = re.exec(raw)) !== null) {
        if (m.index > last) children.push(raw.slice(last, m.index));
        const time = parseTimestampToken(m[0]);
        if (time != null) {
          // Nested Text ignores layout margins. A real space separates
          // adjacent citations and lets the line wrap between tap targets.
          if (m.index > 0 && !/\s/.test(raw.charAt(m.index - 1))) children.push(' ');
          const label = formatTimestamp(time);
          children.push(
            <Text
              key={key++}
              onPress={() => onTimestampPress(time)}
              accessibilityRole="button"
              accessibilityLabel={`${t('action.seek_to_timestamp')} ${label}`}
              className="bg-primary/10 font-mono text-[13px] font-semibold text-primary"
            >
              {`[${label}]`}
            </Text>,
          );
        } else {
          children.push(m[0]);
        }
        last = m.index + m[0].length;
      }
      if (last < raw.length) children.push(raw.slice(last));
      return <Text className="text-sm leading-relaxed text-foreground">{children}</Text>;
    },
    [onTimestampPress, t],
  );

  // ── Example chips: lazy translations (same pipeline as the results list) ──
  // Stable aggregate row order for the measured example transcript cards.
  const exampleVideos = useMemo(
    () => messages.flatMap(m=>m.examples??[]),
    [messages],
  );
  const exampleSegments = useMemo(
    () =>
      exampleVideos.map((ex) => {
        const ml = ex.video.subs_l2[ex.video.matchLineIndex];
        const segs: SubsSearchRowSegment[] = [];
        const match = ml?.line ?? '';
        if (match) segs.push({ text: match, hasTerm: lineHasAnyTerm(match, [word]) });
        return segs;
      }),
    [exampleVideos, word],
  );
  const exampleTranslationInput = useMemo(() => {
    const lines: SubtitleLine[] = [];
    const forms: (string | null | undefined)[] = [];
    const rowStarts: number[] = [];
    for (const segs of exampleSegments) {
      rowStarts.push(lines.length);
      for (const seg of segs) {
        lines.push({ line: seg.text, starttime: 0 });
        forms.push(seg.hasTerm ? firstMatchingForm(seg.text, [word]) : undefined);
      }
    }
    return { lines, forms, rowStarts };
  }, [exampleSegments, word]);
  const exampleDemand=useMeasuredTranslationRows(showTranslation&&examplePlayerIndex===null);
  const exampleKeys=exampleVideos.flatMap((ex,i)=>exampleSegments[i]!.map((_,j)=>JSON.stringify([ex.video.id,ex.video.matchLineIndex,i,j])));
  const {translations:exampleText}=useDemandTranslations(
    exampleTranslationInput.lines.map(line=>line.line),l1Lang.code,baseCode(l2Lang.code),
    exampleTranslationInput.forms,exampleKeys,exampleDemand.visible,'subtitle-search',showTranslation&&examplePlayerIndex===null,
  );
  const exampleTranslations=exampleText.map((line,i)=>line?{line,starttime:exampleTranslationInput.lines[i]!.starttime}:undefined) as SubtitleLine[];



  const handleCopy = useCallback(async (messageId: number) => {
    const target = messages.find((m) => m.id === messageId);
    if (!target?.text) return;
    const displayText=target.role==='assistant'?contextualLemmaDisplayText(target.text):target.text;
    if(!displayText.trim())return;
    await Clipboard.setStringAsync(displayText);
    setCopiedId(messageId);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopiedId(null), 1500);
  }, [messages]);

  // A slow server leaves JS timers running. A blocked JS thread delays them.
  // Include the final interval in case the stream finishes before a tick runs.
  useEffect(() => {
    if (!__DEV__ || !loading) return;
    const started = Date.now();
    let last = started;
    let maxDelayMs = 0;
    const sample = () => {
      const now = Date.now();
      maxDelayMs = Math.max(maxDelayMs, now - last - 100);
      last = now;
    };
    const timer = setInterval(sample, 100);
    return () => {
      clearInterval(timer);
      sample();
      askAiLogger.log('AI explain JS timing', { elapsedMs: last - started, maxDelayMs });
    };
  }, [loading]);

  // Mirror the streaming hook's text into the assistant message being streamed.
  useEffect(() => {
    if (streamingId === null || !explanation) return;
    updateMessage(streamingId, { text: explanation });
  }, [explanation, streamingId, updateMessage]);

  // Clear streamingId when the stream finishes.
  const deliveredLemma = useRef<string | null>(null);
  useEffect(() => {
    if (loading || !onContextLemma) return;
    const first = messages.find(message => message.role === 'assistant');
    const lemma = parseContextLemma(first?.text ?? '');
    if (lemma && deliveredLemma.current !== lemma) {
      deliveredLemma.current = lemma;
      onContextLemma(lemma,parseContextLemmaPos(first?.text ?? ""));
    }
  }, [loading, messages, onContextLemma]);
  const wasLoadingRef = useRef(false);
  useEffect(() => {
    if (loading) {
      wasLoadingRef.current = true;
      return;
    }
    if (wasLoadingRef.current) {
      // A stream that finished with no text and no error is the empty-bubble
      // bug reported from the field: report it with the numbers that separate
      // "server sent nothing" from "the client dropped it" (SPEC-035).
      if (!explanation && !error) {
        askAiLogger.logwarn('AI explain stream finished EMPTY without error', {
          word,
          chars: explanation.length,
        });
      } else {
        askAiLogger.log('AI explain stream finished', {
          word,
          chars: explanation.length,
          error: error ?? undefined,
        });
      }
      wasLoadingRef.current = false;
      setStreamingId(null);
    }
  }, [loading, explanation, error, word]);

  // Fetch when `showAi` is toggled, or when autoLoad + Pro resolve.
  useEffect(() => {
    if (demandMode) return; // reader Ask-AI: no auto response — user must act
    // The one-shot ref (not `messages.length === 0`) is what keeps a second
    // effect run from starting a second stream: `stream()` aborts the previous
    // one, which strands an empty assistant bubble with no way back.
    if ((showAi || autoLoad) && isPro && subLoaded && !loading) {
      if (initialStreamStartedRef.current) return;
      initialStreamStartedRef.current = true;
      fetchExplanation();
    }
  }, [demandMode, showAi, autoLoad, isPro, subLoaded, loading, fetchExplanation]);

  useEffect(() => () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    reset();
    // Let a remount start the automatic stream again instead of reusing the
    // guard set by the aborted previous instance (web parity, SPEC-035).
    initialStreamStartedRef.current = false;
  }, [reset]);

  // When the same component instance is reused for a different word (the
  // dictionary popup re-renders it rather than remounting), drop the previous
  // transcript so the new word can auto-fetch and cannot be answered with the
  // old word's reply. A persisted session is keyed by its entity, not by the
  // word, so it is left alone.
  useEffect(() => {
    if (prevWordRef.current === word) return;
    prevWordRef.current = word;
    if (storageKey) return;
    initialStreamStartedRef.current = false;
    emptyAssistantIdRef.current = null;
    loggedEmptyBubbleRef.current = new Set();
    seededExplanationRef.current = null;
    setMessages([]);
    setStreamingId(null);
    setDroppedByRegenerate(0);
    reset();
  }, [word, reset, storageKey]);

  // Pro gate — still loading subscription
  if (!subLoaded) return null;

  // Pro gate — free user: the app's shared Pro banner (SPEC-134 §7.5). The
  // banner keeps the block explanation, the benefits sentence, the Upgrade
  // button and the signed-out log-in hint.
  if (!isPro) {
    return <ProBanner reason={t('msg.ai_pro_feature')} className="mt-4 mb-2" />;
  }

  // Not yet toggled — show the button (skip when autoLoad or demandMode)
  if (!showAi && !autoLoad && !demandMode) {
    return (
      <View className="mt-4 pb-2">
        <Button
          onPress={() => setShowAi(true)}
          variant="outline"
        >
          <Sparkles size={16} color={ICON_PRIMARY} />
          <Text className={buttonTextClass('outline')}>{t('action.let_ai_explain')}</Text>
        </Button>
      </View>
    );
  }

  // Loading before the first assistant placeholder exists
  if (loading && !explanation && messages.length === 0) {
    return (
      <View className="mt-4">
        <View className="flex-row items-center gap-2">
          <ActivityIndicator size="small" color={ICON_MUTED} />
          <Text className="text-sm text-muted-foreground">{t('msg.getting_ai_response')}</Text>
        </View>
      </View>
    );
  }

  // Streaming or complete — show the chat transcript
  if (demandMode || messages.length > 0 || loading || error) {
    return (
      <View className="mt-4 mb-2">
        {readerContent && (readerContent.text?.length ?? 0) > READER_AI_CONTEXT_WARN_MAX ? (
          <View className="mb-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 dark:border-amber-800 dark:bg-amber-950">
            <Text className="text-xs text-amber-700 dark:text-amber-300">
              {t('msg.reader_context_too_large')}
            </Text>
          </View>
        ) : null}
        <View className="mb-2 flex-row items-center justify-between gap-2">
          <View className="flex-row items-center gap-2">
            <Sparkles size={12} color={ICON_MUTED} />
            <Text className="text-xs text-muted-foreground">{t('label.ai_says')}</Text>
            {loading && <ActivityIndicator size="small" color={ICON_MUTED} />}
          </View>
          {storageKey && messages.length > 0 ? (
            <Pressable onPress={handleClear} className="rounded-md px-1.5 py-0.5 active:bg-muted" accessibilityRole="button">
              <Text className="text-[11px] text-muted-foreground">{t('action.clear_conversation')}</Text>
            </Pressable>
          ) : null}
        </View>

        {droppedByRegenerate > 0 ? (
          <View className="mb-2 rounded-md border border-border bg-muted/60 px-3 py-2">
            <Text className="text-xs text-muted-foreground">
              {t('msg.regenerate_removed_turns', { n: droppedByRegenerate })}
            </Text>
          </View>
        ) : null}

        {/* Chat transcript — explicit per-message margins (mb-3) so the gap
            between a user follow-up bubble and the AI response that follows
            is always visible, independent of container space-y support. */}
        <View>
          {messages.map((message) => {
            const streaming = loading && message.id === streamingId;
            const displayText = contextualLemmaDisplayText(message.text, streaming);
            return message.role === 'user' ? (
              <View key={message.id} className="mb-3 items-end">
                <View className="max-w-[85%] rounded-2xl rounded-br-sm bg-primary px-3 py-2">
                  <Text className="text-sm text-primary-foreground">{message.label}</Text>
                </View>
              </View>
            ) : (
              <View key={message.id} className="mb-3 items-start">
                <View className="max-w-[95%] rounded-2xl rounded-bl-sm border border-border bg-background px-3 py-2">
                  {message.loading ? (
                    <View className="flex-row items-center gap-2">
                      <ActivityIndicator size="small" color={ICON_MUTED} />
                      <Text className="text-xs text-muted-foreground">{t('msg.getting_ai_response')}</Text>
                    </View>
                  ) : streaming && !displayText.trim() ? (
                    <ActivityIndicator size="small" color={ICON_MUTED} />
                  ) : !displayText.trim() && (message.examples?.length ?? 0) === 0 ? (
                    // A finished reply with no text at all used to render as a
                    // silent empty bubble (the reported bug). Say so instead,
                    // and leave the regenerate button as the way out.
                    (() => {
                      if (!loggedEmptyBubbleRef.current.has(message.id)) {
                        loggedEmptyBubbleRef.current.add(message.id);
                        askAiLogger.logwarn('AI explain rendered empty assistant bubble', {
                          id: message.id,
                          word,
                          loading,
                          streamingId,
                          error: error ?? undefined,
                          messages: messages.length,
                        });
                      }
                      return (
                        <Text className="text-sm text-muted-foreground">
                          {t('msg.ai_chat_reply_failed')}
                        </Text>
                      );
                    })()
                  ) : quoteChips && onQuotePress && displayText ? (
                    renderInlineQuotes(displayText)
                  ) : onTimestampPress && displayText ? (
                    renderTimestampedText(displayText)
                  ) : (
                    <MarkdownExplanation
                      text={displayText}
                      l2Code={l2Lang.code}
                      streaming={streaming}
                    />
                  )}
                  {(message.examples?.length ?? 0) > 0 && (
                    <View className="mt-2">
                      {message.pattern && (
                        <View className="mb-2 rounded-lg border border-border bg-muted/60 px-2 py-1">
                          <Text className="text-[11px] font-semibold text-foreground">
                            {message.pattern.heading}
                          </Text>
                          {message.pattern.pattern ? (
                            <Text className="text-[10px] text-muted-foreground">
                              {message.pattern.pattern}
                            </Text>
                          ) : null}
                        </View>
                      )}
                      {message.examples!.map((ex) => {
                        const i=exampleVideos.indexOf(ex);
                        const demandKey=JSON.stringify([ex.video.id,ex.video.matchLineIndex,i,0]);
                        return <View key={demandKey} {...exampleDemand.rowProps(demandKey)}>
                          <SubsSearchRow
                            video={ex.video}
                            isActive={false}
                            onSelect={() => openExamplePlayer(i)}
                            segments={exampleSegments[i] ?? []}
                            highlightTerms={[word]}
                            showTranslation={showTranslation}
                            translationStart={exampleTranslationInput.rowStarts[i] ?? 0}
                            translations={exampleTranslations}
                          />
                          {ex.explanation ? (
                            <Text className="mb-2 text-xs leading-relaxed text-muted-foreground">
                              {ex.explanation}
                            </Text>
                          ) : null}
                        </View>
                      })}
                    </View>
                  )}
                </View>
                <View className="mt-1 flex-row items-center gap-1 pl-1">
                  {(message.examples?.length ?? 0) === 0 && message.prompt && (
                    <Button
                      onPress={() => handleRegenerate(message.id)}
                      disabled={loading}
                      variant="ghost"
                      size="icon"
                      accessibilityLabel={t('action.regenerate')}
                    >
                      <RefreshCw size={12} color={ICON_MUTED} />
                    </Button>
                  )}
                  <Button
                    onPress={() => handleCopy(message.id)}
                    disabled={loading || message.loading || !displayText.trim()}
                    variant="ghost"
                    size="icon"
                    accessibilityLabel={t('action.copy')}
                  >
                    {copiedId === message.id ? (
                      <Check size={12} color={ICON_PRIMARY} />
                    ) : (
                      <Copy size={12} color={ICON_MUTED} />
                    )}
                  </Button>
                </View>
              </View>
            );
          })}
        </View>

        {error && (
          <ErrorNotice message={localizedError(t, error)} className="mt-2" />
        )}

        {followUpPresets.filter((p) => !usedPresetKeys.has(presetKey(p))).length > 0 && (
          <View className="mt-3 flex-row flex-wrap justify-end gap-2">
            {followUpPresets
              .filter((p) => !usedPresetKeys.has(presetKey(p)))
              .map((p) => (
                <Pressable
                  key={presetKey(p)}
                  onPress={() => handleFollowUp(p)}
                  disabled={loading}
                  className="rounded-lg rounded-br-none border border-border px-3 py-1.5 active:bg-muted disabled:opacity-40"
                >
                  <Text className="text-sm font-medium text-foreground">{t(p.labelKey)}</Text>
                </Pressable>
              ))}
          </View>
        )}

        {/* Free-form follow-up input — lets the user ask anything about the
            word/phrase in the ongoing multi-turn chat. Disabled while a reply
            is streaming so turns stay ordered. */}
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          enabled={Platform.OS === 'ios' && !keyboardAwareParent}
        >
          <View className="mt-3 flex-row items-center gap-2">
            <TextInput
              value={freeFormText}
              onChangeText={setFreeFormText}
              placeholder={t('placeholder.ask_follow_up')}
              testID="ai-follow-up-input"
              editable={!loading}
              placeholderTextColor={ICON_MUTED}
              onSubmitEditing={() => handleSendFreeForm(freeFormText)}
              returnKeyType="send"
              className="h-9 flex-1 rounded-md border border-border bg-background px-3 text-sm text-foreground"
            />
            <Button
              onPress={() => handleSendFreeForm(freeFormText)}
              disabled={loading || !freeFormText.trim()}
              variant="outline"
              size="sm"
              accessibilityLabel={t('action.send')}
              testID="ai-follow-up-send"
            >
              <Send size={14} color={ICON_PRIMARY} />
              <Text className={buttonTextClass('outline')}>{t('action.send')}</Text>
            </Button>
          </View>
        </KeyboardAvoidingView>

        {/* ── Example player modal — the same shared modal the subs-search
            results rows open (mini player + controls + subtitles with
            singleline | multiline). Rendered through the native Dialog
            portal, so it sizes against the screen even when opened from the
            dictionary popup. Opened by tapping an example chip. ── */}
        <SubsSearchPlaybackModal
          videos={exampleVideos.map((ex) => ex.video)}
          index={examplePlayerIndex}
          onIndexChange={setExamplePlayerIndex}
          highlightTerms={[word]}
        />
      </View>
    );
  }

  return null;
}
