import { createSavedEntrySnapshot, findSavedEntryId } from '@langplayer/shared';
import { DictionaryInlineDefinitions } from './DictionaryInlineDefinitions';
import React, { useEffect, useRef, useState } from 'react';
import { View, Text, type StyleProp, type ViewStyle } from 'react-native';
import { levelSubtleBgClass, levelSubtleTextClass } from '@/lib/level-colors';
import { Pressable } from '@/components/ui/pressable';
import { Button } from '@/components/ui/button';
import { router } from 'expo-router';
import type { DictionaryEntry, SavedWordContext } from '@langplayer/shared';
import { buildImageSearchUrls, buildPlaybackVideoFromContext, formatProficiencyLevel, primaryScale, shouldShowLevel } from '@langplayer/shared';
import { baseCode, formatPronunciation, getSrsReviewStatus, popupPartOfSpeech, type SrsReviewStatus } from '@langplayer/utils';
import { useT } from '@/hooks/use-t';
import { useScriptPreference } from '@/hooks/use-script-preference';
import { useGlyphLang } from '@/hooks/use-glyph-lang';
import { BookOpen, Bookmark, BookmarkCheck, ExternalLink, Play, Video } from 'lucide-react-native';
import { SubsSearchPlaybackModal } from '@/components/video/SubsSearchPlaybackModal';
import { ReaderSourceIcon } from './SavedWordSource';
import { ICON_MUTED, ICON_PRIMARY } from '@/lib/theme-colors';
import { SaveButton } from './SaveButton';
import { SpeakButton } from '@/components/dictionary/SpeakButton';
import { useSavedWords } from '@/hooks/use-saved-words';
import { useSrs } from '@/contexts/SrsContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import { dictionaryEntryLogger } from '@/lib/logger';
import { WebViewSheet } from '@/components/WebViewSheet';
import { RareGlyphText } from '@/components/RareGlyphText';
import { TokenizedText } from '@/components/TokenizedText';

const { log } = dictionaryEntryLogger;

interface DictionaryEntryCardProps {
  entry: DictionaryEntry;
  /** 'compact' = popup/list view; 'full' = detail page view */
  variant?: 'compact' | 'full';
  /** Called when the card is tapped (navigates to entry detail page). */
  onPress?: (entry: DictionaryEntry) => void;
  /** Popup mode: only the head word is tappable (navigates to the detail
   *  page) — tapping anywhere else on the card does nothing. Defaults to
   *  false (whole card taps navigate). */
  headOnlyLink?: boolean;
  popup?: boolean;
  /** The popup header owns this exact entry's headword, audio and bookmark. */
  mergedPopupHeader?: boolean;
  /** ISO 639-1 code of the target language (for script preference + pitch accent). */
  l2Code?: string;
  /** ISO 639-1 code of the user's L1 (for SpeakButton / AI explain language context). */
  l1Code?: string;
  /** Optional save button to render at the top-right of the card. */
  saveButton?: React.ReactNode;
  /** Context for save/bookmark button. */
  saveContext?: SavedWordContext;
  /** Pre-formatted pronunciation override. Uses formatPronunciation if omitted. */
  pronunciation?: string | null;
  /**
   * Hide the dictionary/source name in the footer (e.g. "HSK CEDICT").
   * The saved-words grid and the Word List (SPEC-126) set this: the card is
   * the word, not an advertisement for which dictionary it came from. The
   * full entry page keeps the attribution.
   */
  hideSourceName?: boolean;
  /**
   * Hide the Google Images link, keeping Bing Images (SPEC-126 § Word card).
   * ADR-0046's 2026-10-05 amendment put both engines on entry cards; the
   * compact word card keeps only Bing because Google is blocked in mainland
   * China and the second link is noise on a browsing grid.
   */
  hideGoogleImages?: boolean;
  /**
   * Extra style for the card root. The Word List and saved-words grids use it
   * to make every card in a row fill the row's height (`flexGrow: 1`) so a
   * short definition does not leave a ragged bottom edge next to a long one
   * (SPEC-126 § Grid).
   */
  rootStyle?: StyleProp<ViewStyle>;
  /**
   * SRS review status supplied by a list container that already owns the SRS
   * store (e.g. the saved-words page). When present the card renders the dot
   * from this value and does NOT subscribe to the shared SRS store context,
   * so a long word list re-renders only the row whose status changes.
   * `null` means "looked up, no card".
   */
  srsStatus?: SrsReviewStatus;
}

/** Cap a source title to 5 space-delimited words or 15 characters, whichever is shorter. */
function capSourceTitle(title: string): string {
  const trimmed = title.trim();
  const words = trimmed.split(/\s+/).slice(0, 5).join(' ');
  const chars = trimmed.slice(0, 15);
  const capped = words.length < chars.length ? words : chars;
  const truncated = trimmed.split(/\s+/).length > 5 || trimmed.length > 15;
  return truncated ? `${capped.trim()}…` : trimmed;
}

/** SRS review-status dot colors (match the review page's blue/red/green counts). */
const SRS_STATUS_DOT_CLASSES: Record<'new' | 'learning' | 'review', string> = {
  new: 'bg-blue-500',
  learning: 'bg-red-500',
  review: 'bg-green-500',
};

/** i18n key for a review-status dot's accessibility label. */
const SRS_STATUS_LABEL_KEY: Record<'new' | 'learning' | 'review', string> = {
  new: 'msg.srs_status_new',
  learning: 'msg.srs_status_learning',
  review: 'msg.srs_status_review',
};

/**
 * The SRS review-status dot.
 *
 * A card that receives `srsStatus` from its container renders it directly. A
 * card without one falls back to the shared SRS store — kept in a child
 * component so only cards that need a status subscribe to the store context
 * (ADR-0064).
 */
function SrsStatusDotView({ status }: { status: SrsReviewStatus }) {
  const t = useT();
  if (!status) return null;
  return (
    <View
      className={`h-2.5 w-2.5 rounded-full ${SRS_STATUS_DOT_CLASSES[status]}`}
      accessibilityLabel={t(SRS_STATUS_LABEL_KEY[status])}
    />
  );
}

function SrsStatusDotFromHook({ l2Code, entryId }: { l2Code: string; entryId: string }) {
  const { getCard } = useSrs();
  return <SrsStatusDotView status={getSrsReviewStatus(getCard(l2Code, entryId))} />;
}

/** Merged popup header owns the status indicator alongside its bookmark. */
export function SavedEntrySrsDot({ l2Code, entryId }: { l2Code: string; entryId: string }) {
  const { savedWords } = useSavedWords(l2Code);
  return (savedWords[l2Code] ?? []).some(word => word.id === entryId)
    ? <SrsStatusDotFromHook l2Code={l2Code} entryId={entryId} /> : null;
}

/**
 * Highlights every occurrence of the saved word's surface form inside the
 * context sentence, mirroring the web review page's highlightForm logic.
 */
function HighlightForm({ text, form }: { text: string; form?: string }) {
  if (!form) return <Text>{text}</Text>;
  const parts = text.split(form);
  if (parts.length === 1) return <Text>{text}</Text>;
  return (
    <Text>
      {parts.map((part, i) => (
        <React.Fragment key={i}>
          {part}
          {i < parts.length - 1 && (
            <Text className="font-bold text-foreground">{form}</Text>
          )}
        </React.Fragment>
      ))}
    </Text>
  );
}

/** Renders the entry details for a dictionary lookup result — compact in popups, full on detail pages.
 *  No tabs. Use DictionaryEntryTabs to wrap this card with tabbed sections (Examples, DeepSeek, etc.). */
export function DictionaryEntryCard({
  entry,
  variant = 'compact',
  onPress,
  headOnlyLink = false,
  popup = false,
  mergedPopupHeader = false,
  l2Code = '',
  l1Code,
  saveButton,
  saveContext,
  pronunciation: pronunciationOverride,
  hideSourceName = false,
  hideGoogleImages = false,
  rootStyle,
  srsStatus: srsStatusProp,
}: DictionaryEntryCardProps) {
  // Imperative `router` (not useRouter): the compact variant renders inside
  // sheets/dialogs (dictionary sidebar, popup) whose rendering context varies
  // (RN Modal today, portal historically) — the context-free imperative router
  // works everywhere and matches the app's dialog-content pattern.
  const t = useT();
  const { user, loading: authLoading } = useAuth();
  const { l1Lang, l2Lang } = useLanguage();
  // Which engine's image search the sheet is showing, if any (SPEC-094: both
  // Bing and Google are offered, each scoped to the target language).
  const [imageSearch, setImageSearch] = useState<{ url: string; titleKey: string } | null>(null);
  const { hasWord, savedWords, saveWord, removeWord } = useSavedWords(l2Lang.code);
  const [wordSaved, setWordSaved] = React.useState(false);
  const lastLoggedEntryRef = useRef<DictionaryEntry | null>(null);

  // Log the full entry details as soon as a card receives a loaded entry.
  useEffect(() => {
    if (lastLoggedEntryRef.current === entry) return;
    lastLoggedEntryRef.current = entry;
    log('[dictionaryEntry] loaded', {
      id: entry.id,
      head: entry.head,
      l2: l2Code,
      l1: l1Code,
      variant,
      source: entry.dictionary?.name ?? entry.source,
      definitions: entry.definitions,
      entry,
    });
  }, [entry, l2Code, l1Code, variant]);

  // Sync wordSaved with the async SecureStore load
  React.useEffect(() => {
    setWordSaved(!!findSavedEntryId(savedWords[l2Lang.code] ?? [], entry.id, l2Lang.code));
  }, [hasWord, savedWords, l2Lang.code, entry.id]);

  const toggleSave = React.useCallback(() => {
    if (wordSaved) {
      removeWord(l2Lang.code, findSavedEntryId(savedWords[l2Lang.code] ?? [], entry.id, l2Lang.code) ?? entry.id);
      setWordSaved(false);
    } else {
      if (authLoading) return;
      if (!user) {
        router.push('/login' as any);
        return;
      }
      saveWord(l2Lang.code, {
        id: entry.id,
        entrySnapshot: createSavedEntrySnapshot(entry.id, l2Lang.code, l1Lang.code, entry),
        head: entry.head,
        dictionaryId: entry.dictionary?.id ?? '',
        entryId: entry.id,
        // Preserve the surrounding sentence + surface form so review cards
        // and the saved-words page can show context (SPEC-053 Phase 2 test).
        ...(saveContext ? { context: saveContext as unknown as Record<string, unknown> } : {}),
        ...(saveContext?.form ? { forms: [saveContext.form] } : {}),
      });
      setWordSaved(true);
    }
  }, [
    wordSaved,
    savedWords,
    l2Lang.code,
    l1Lang.code,
    entry,
    entry.id,
    entry.head,
    entry.dictionary?.id,
    saveContext,
    saveWord,
    removeWord,
    user,
    authLoading,
    router,
  ]);
  const { apply, getAlternateScript } = useScriptPreference(l2Code);
  const glyphLang = useGlyphLang(l2Code);
  const { head, alternate } = apply(entry.head, entry.alternate);
  const displayAlternate = getAlternateScript({ ...entry, head, alternate });

  // ── Shared saved-word metadata — date, source and sentence on both cards.
  // Mirrors the web DictionaryEntryCard's saved-metadata block. ──
  const savedRecord = (savedWords[l2Lang.code] ?? []).find((w) => w.id === entry.id);
  const savedInstances = savedRecord?.instances;
  const savedCtx = savedInstances?.[savedInstances.length - 1]?.context
    ?? (savedRecord?.context as unknown as SavedWordContext | undefined);
  const saveDateStr = savedRecord?.date
    ? new Date(savedRecord.date).toLocaleDateString(l1Code ?? 'en')
    : savedRecord?.savedAt
      ? new Date(savedRecord.savedAt).toLocaleDateString(l1Code ?? 'en')
      : '';
  const contextSentence = savedCtx?.text && savedCtx.text !== head ? savedCtx.text : undefined;
  const hasVideoSource = !!(savedCtx?.youtube_id || savedCtx?.videoTitle);
  const hasTextSource = !!savedCtx?.textTitle;
  const sourceLabel = hasVideoSource
    ? (savedCtx?.videoTitle ? capSourceTitle(savedCtx.videoTitle) : undefined)
    : hasTextSource ? (savedCtx?.textTitle ? capSourceTitle(savedCtx.textTitle) : undefined) : undefined;

  // ── Saved-context playback (SPEC-066) ──
  // When the saved context is from a YouTube video, the source portion of the
  // saved-metadata line is tappable and reopens the shared subs-search playback
  // modal, cued/paused at the saved timestamp.
  const [contextPlaying, setContextPlaying] = useState(false);
  const playbackVideo = savedCtx ? buildPlaybackVideoFromContext(savedCtx) : null;

  // ── Shared: SRS review-status dot — shown when this entry is a saved word
  // with an SRS card. Matches the review page's blue/red/green deck-count
  // indicator. Rendered beside the level badges in BOTH compact and full mode.
  // A container that already owns the SRS store passes `srsStatus`, so the
  // card does not mount the hook (and its `GET /srs`) once per card.
  const srsDot =
    !mergedPopupHeader && l2Code && savedRecord ? (
      srsStatusProp !== undefined ? (
        <SrsStatusDotView status={srsStatusProp} />
      ) : (
        <SrsStatusDotFromHook l2Code={l2Lang.code} entryId={entry.id} />
      )
    ) : null;

  const scale = primaryScale(l2Code);
  // Format each level with its own scale so HSK badges show the year/version
  // (e.g. "HSK:2025 3"); Chinese shows only HSK levels, other languages all.
  // Defensive: a malformed/partial entry (missing levels array or a null
  // element) must never crash the card — the sidebar renders many of these
  // at once and one bad row used to take the whole sheet down.
  const formattedLevels = (Array.isArray(entry.levels) ? entry.levels : [])
    .filter((l): l is NonNullable<typeof l> => !!l && l.numeric != null && shouldShowLevel(l, l2Code))
    .map((l) => formatProficiencyLevel(l, scale));
  const isFull = variant === 'full';

  const formattedPron = pronunciationOverride !== undefined
    ? pronunciationOverride
    : formatPronunciation(entry, l2Code);

  // Study materials coverage
  const studyMaterials = entry.studyMaterials;

  // ── Shared: level + POS badges ──
  const badges = (
    <View className="flex-row flex-wrap gap-1">
      {formattedLevels.map((level, i) => (
        <View key={i} className={`rounded px-1.5 py-0.5 ${levelSubtleBgClass(level.numeric ?? 0)}`}>
          <Text className={`text-[10px] font-bold ${levelSubtleTextClass(level.numeric ?? 0)}`}>{level.short}</Text>
        </View>
      ))}

    </View>
  );

  // ── Shared: source line ──
  const sourceName = entry.dictionary?.name ?? entry.source;
  const displaySource = sourceName === 'AI-Generated' || sourceName === 'LLM'
    ? t('label.ai_generated')
    : sourceName;
  // Language-scoped image search (SPEC-094). The card's own `l2Code` prop is
  // optional on several call sites, so fall back to the routed L2 from the
  // language context — scoping the term to the wrong language is exactly the
  // bug this exists to prevent ("pies" is pastry in English, feet in Spanish).
  const imageSearchUrls = buildImageSearchUrls(entry.head, baseCode(l2Code || l2Lang.code));
  const imageSearchLinks = ([
    { key: 'bing-images', url: imageSearchUrls.bing, titleKey: 'external.bing_images' },
    { key: 'google-images', url: imageSearchUrls.google, titleKey: 'external.google_images' },
  ] as const).filter(({ key }) => !(hideGoogleImages && key === 'google-images'));
  const sourceLine = (
    <View className="flex-row flex-wrap items-center gap-2">
      {!hideSourceName && (
        <Text className="text-xs text-muted-foreground/50">
          {displaySource}
          {entry.match_type && entry.match_type !== 'exact' && (
            <Text className="text-xs text-amber-600"> · {entry.match_type}</Text>
          )}
        </Text>
      )}
      {/* Both engines, each scoped to the L2 (ADR-0046 2026-10-05 amendment).
          Bing first: it is reachable from mainland China, where Google is not.
          SPEC-126: the compact word card keeps only Bing (hideGoogleImages). */}
      {imageSearchLinks.map(({ key, url, titleKey }) => (
        <Pressable
          key={key}
          onPress={() => setImageSearch({ url, titleKey })}
          className="flex-row items-center gap-0.5"
          accessibilityRole="link"
          accessibilityLabel={t(titleKey)}
        >
          <ExternalLink size={10} color={ICON_MUTED} />
          <Text className="text-xs text-muted-foreground/50 underline">{t(titleKey)}</Text>
        </Pressable>
      ))}
    </View>
  );

  const savedMetadata = (
    <>
      {/* Saved metadata — date · source type + title · context sentence (form highlighted) */}
      {savedRecord && (
        <View className={popup ? "mt-1 gap-0.5" : "mt-2 gap-1"} testID="dictionary-saved-context">
          <View className="flex-row items-start gap-1">
            <BookmarkCheck size={12} color={ICON_MUTED} style={{ marginTop: 2 }} />
            {/* A playable video context gets a dedicated tappable source row
                (a nested Pressable, so it captures the touch and never ALSO
                triggers the card's own onPress navigation). The source icon
                lives OUTSIDE the Text — Svg (lucide icon) cannot be a child
                of an RN <Text> (crashes on Android, drops the icon on iOS). */}
            {hasVideoSource && playbackVideo ? (
              <Pressable
                onPress={() => setContextPlaying(true)}
                accessibilityRole="button"
                accessibilityLabel={t('action.watch')}
                className="min-w-0 flex-1 flex-row items-center gap-1"
              >
                <Play size={15} color={ICON_PRIMARY} fill={ICON_PRIMARY} />
                {sourceLabel && (
                  <Text className="shrink text-xs text-muted-foreground" numberOfLines={1}>
                    {sourceLabel}
                  </Text>
                )}
              </Pressable>
            ) : (
              <>
                {(hasVideoSource || hasTextSource) && (
                  <View className="flex-row items-center gap-1" style={{ marginTop: 3 }}>
                    {hasVideoSource ? <Video size={12} color={ICON_MUTED} /> : <ReaderSourceIcon kind={savedCtx?.readerKind} />}
                  </View>
                )}
                <Text className="flex-1 text-xs text-muted-foreground" numberOfLines={popup ? 2 : 3}>
                  {saveDateStr
                    ? <Text className="text-muted-foreground">{saveDateStr}</Text>
                    : null}
                  {sourceLabel && (
                    <Text>{' · '}{sourceLabel}</Text>
                  )}
                  {contextSentence && (
                    <Text> · “<HighlightForm text={contextSentence} form={savedCtx?.form} />”</Text>
                  )}
                </Text>
              </>
            )}
          </View>
          {/* For a playable video, the date + context sentence sit below the
              tappable source row (the source label moved out of the flowing
              text for its own tap target). */}
          {hasVideoSource && playbackVideo && (
            <Text className="pl-5 text-xs text-muted-foreground" numberOfLines={3}>
              {saveDateStr
                ? <Text className="text-muted-foreground">{saveDateStr}</Text>
                : null}
              {contextSentence && (
                <Text> · “<HighlightForm text={contextSentence} form={savedCtx?.form} />”</Text>
              )}
            </Text>
          )}
        </View>
      )}
      {playbackVideo && (
        <SubsSearchPlaybackModal
          videos={[playbackVideo]}
          index={contextPlaying ? 0 : null}
          onIndexChange={(i) => setContextPlaying(i !== null)}
          highlightTerms={savedCtx?.form ? [savedCtx.form] : []}
          autoplay={false}
        />
      )}
    </>
  );

  // ── COMPACT variant ──
  if (!isFull) {
    // Defensive shape guards: entries arriving from the sidebar/popup pipeline
    // can be partial (enrichment fallbacks, legacy ids) — a non-array
    // definitions field or a missing head must degrade, never throw.
    const compactDefs = Array.isArray(entry.definitions) ? entry.definitions : [];
    const pos = typeof entry.part_of_speech === 'string' ? entry.part_of_speech : undefined;
    const displayHead = head || entry.head || entry.id || '?';
    // Popup mode (headOnlyLink): the card itself is inert — only the head
    // word is tappable (navigates to the detail page). Otherwise the whole
    // card is the press target (sidebar/search).
    const isHeadOnly = headOnlyLink && !!onPress;
    const CardRoot = (isHeadOnly ? View : Pressable) as React.ElementType;
    return (
      <CardRoot
        {...(isHeadOnly
          ? {}
          : { onPress: () => { onPress?.(entry); } })}
        className={mergedPopupHeader ? '' : `rounded-xl border border-border bg-card px-4 pt-1 pb-2${isHeadOnly ? '' : ' active:bg-muted'}`}
        style={rootStyle}
      >
        {/* Head + alt + pronunciation + badges */}
        <View className={popup ? "flex-row items-center" : "flex-row items-start"}>
          <View className={`min-w-0 flex-1 flex-row flex-wrap items-center gap-2 ${popup && !mergedPopupHeader && saveButton ? 'min-h-11 content-center' : ''}`}>
            {!mergedPopupHeader && (isHeadOnly ? (
              <Pressable
                onPress={() => onPress!(entry)}
                className="active:opacity-70"
                accessibilityRole="button"
                accessibilityLabel={t('action.open_in_dictionary')}
              >
                <Text lang={glyphLang} className="text-lg font-bold text-foreground"><RareGlyphText text={displayHead} /></Text>
              </Pressable>
            ) : (
              <Text lang={glyphLang} className="text-lg font-bold text-foreground"><RareGlyphText text={displayHead} /></Text>
            ))}
            {displayAlternate && displayAlternate !== head && (
              <Text className="text-xs text-muted-foreground" lang={glyphLang}><RareGlyphText text={displayAlternate} /></Text>
            )}
            {!mergedPopupHeader && <SpeakButton text={displayHead} l2Code={l2Code} size={14} />}
            {/* SPEC-080 Rule 10 (mobile parity, SPEC-088): the phonetic row is
                L2 content and carries the reading's language tag like every
                other L2 run, so Core Text / textLocale substitute the right
                face for its combining marks (e.g. the French nasal `ɑ̃`). */}
            {formattedPron ? (
              /* `font-ipa` (SPEC-131): the system font cannot position these
                 marks, so the reading is set in the phonetic face. RN has no
                 font stacks; the platform falls back per glyph, which is what
                 keeps a kana reading readable and still supplies ꜜ. */
              <Text className="text-sm text-muted-foreground font-ipa" lang={glyphLang}>{formattedPron}</Text>
            ) : null}
            {popup && formattedLevels.length > 0 && badges}
          </View>
          {!popup && badges}
          {srsDot}
          {popup && !mergedPopupHeader && saveButton}
        </View>

        {popup ? (
          <View className="mt-1 gap-1">
            <DictionaryInlineDefinitions key={entry.id} definitions={compactDefs} partOfSpeech={popupPartOfSpeech(pos, t)} moreLabel={t('action.show_more')} lessLabel={t('action.show_less')} />
          </View>
        ) : (pos || compactDefs.length > 0) && (
          <Text className="mt-2 text-sm leading-snug text-muted-foreground">
            {pos && (
              <Text className="italic">{pos}{'  '}</Text>
            )}
            {compactDefs.map((def, i) => (
              <Text key={i}>
                <Text className="font-bold">{i + 1}</Text>
                {' '}{def}{i < compactDefs.length - 1 ? '  ' : ''}
              </Text>
            ))}
          </Text>
        )}

        {savedMetadata}

        {/* Source + save */}
        {popup ? (
          (sourceName === 'LLM' || sourceName === 'AI-Generated' || entry.source === 'llm' || entry.dictionary?.id === 'llm') &&
          <Text className="mt-2 text-xs text-muted-foreground">{t('label.ai_generated')}</Text>
        ) : (displaySource || saveContext || saveButton) && (
          <View className="mt-2 flex-row items-center justify-between">
            <View className="flex-1">
              {sourceLine}
            </View>
            {saveButton
              ? <View className="ml-1">{saveButton as any}</View>
              : saveContext ? (
                <Button
                  onPress={(e) => { e.stopPropagation(); toggleSave(); }}
                  hitSlop={8}
                  variant="ghost"
                  size="icon"
                  accessibilityLabel={wordSaved ? t('action.remove_from_saved') : t('action.save_word')}
                >
                  {wordSaved
                    ? <BookmarkCheck size={20} color="#f59e0b" fill="#f59e0b" />
                    : <Bookmark size={20} color="#f59e0b" />}
                </Button>
              ) : null}
          </View>
        )}

        {/* Image Search Sheet — full-screen modal (also works in compact cards) */}
        <WebViewSheet
          visible={imageSearch !== null}
          url={imageSearch?.url ?? ''}
          title={t(imageSearch?.titleKey ?? 'action.search_images')}
          onClose={() => setImageSearch(null)}
        />
      </CardRoot>
    );
  }

  // ── FULL variant ──
  return (
    <View>
      {/* Head + alt script + badges — tappable to navigate to entry detail page */}
      <Pressable
        onPress={() => {
          if (onPress) {
            onPress(entry);
          } else {
            router.push(`/(tabs)/(vocab)/word/${encodeURIComponent(entry.id)}` as any);
          }
        }}
        className="active:opacity-70"
      >
        <View className="flex-row items-start gap-2">
          <Text className="text-3xl font-bold text-foreground shrink-0" lang={glyphLang}><RareGlyphText text={head} /></Text>
          {displayAlternate && (
            <Text className="mt-2 text-base text-muted-foreground shrink-0" lang={glyphLang}><RareGlyphText text={displayAlternate} /></Text>
          )}
          <View className="flex-1" />
          {badges}
          {srsDot}
        </View>
      </Pressable>

      {/* Pronunciation row */}
      <View className="mt-2 flex-row flex-wrap items-center gap-2">
        <SpeakButton text={head} l2Code={l2Code} size={18} />
        {formattedPron && (
          <Text className="text-base text-muted-foreground font-ipa" lang={glyphLang}>{formattedPron}</Text>
        )}
      </View>

      {/* Definitions */}
      {entry.definitions.length > 0 && (
        <View className="mt-4 rounded-lg bg-muted/40 p-3">
          {entry.part_of_speech && (
            <Text className="mb-2 text-xs italic text-muted-foreground">{entry.part_of_speech}</Text>
          )}
          {entry.definitions.map((def, i) => (
            <View key={i} className="flex-row gap-2 mb-1.5">
              {entry.definitions.length > 1 && (
                <Text className="text-sm text-muted-foreground shrink-0">{i + 1}.</Text>
              )}
              <Text className="text-sm text-foreground flex-1">{def}</Text>
            </View>
          ))}
        </View>
      )}

      {/* Classifiers */}
      {entry.classifier && entry.classifier.length > 0 && (
        <View className="mt-4">
          <Text className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {entry.classifier[0]!.kind === 'gender' ? t('title.gender') :
             entry.classifier[0]!.kind === 'measure_word' ? t('title.measure_words') :
             t('title.classifiers')}
          </Text>
          <View className="flex-row flex-wrap gap-2">
            {entry.classifier.map((cl, i) => (
              <View key={i} className="rounded-lg bg-primary/10 px-2.5 py-1">
                {cl.kind === 'measure_word' ? (
                  <Text className="text-sm">
                    <Text className="font-medium" lang="zh-Hans">{cl.simplified}</Text>
                    {' '}
                    <Text className="text-muted-foreground">{cl.reading}</Text>
                  </Text>
                ) : (
                  <Text className="text-sm text-muted-foreground">{cl.value}</Text>
                )}
              </View>
            ))}
          </View>
        </View>
      )}

      {/* Study material coverage */}
      {studyMaterials && studyMaterials.length > 0 && (
        <View className="mt-4 rounded-lg bg-blue-50/50 p-3 dark:bg-blue-950/20">
          <Text className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {t('title.textbook_appearances')}
          </Text>
          {studyMaterials.map((m, i) => (
            <View key={i}>
              <View className="flex-row items-center gap-1.5">
                <BookOpen size={14} color={ICON_MUTED} />
                <Text className="text-xs font-medium text-blue-700 dark:text-blue-300">
                  {m.material} {m.location?.book ? `Book ${m.location.book}` : ''}{m.location?.lesson ? `, Lesson ${m.location.lesson}` : ''}{m.location?.dialog ? `, Dialog ${m.location.dialog}` : ''}
                </Text>
              </View>
              {m.example && (
                /* SPEC-114: the textbook example is an L2 reading line — render it
                   through TokenizedText so the learner's script preference
                   (ADR-0019) and phonetics setting apply, and words are tappable
                   for lookup (a stacked popup, like the popup's context sentence). */
                <View className="mt-1">
                  <TokenizedText text={m.example} l2Code={l2Code ?? l2Lang.code} />
                </View>
              )}
              {m.exampleTranslation && (
                <Text className="mt-0.5 text-sm text-muted-foreground">{m.exampleTranslation}</Text>
              )}
              {i < studyMaterials.length - 1 && <View className="my-2 h-px bg-border" />}
            </View>
          ))}
        </View>
      )}

      {/* Han script detail */}
      {entry.han_script && (entry.han_script.traditional || entry.han_script.simplified) && (
        <View className="mt-3 flex-row gap-4">
          {entry.han_script.simplified && entry.han_script.simplified !== head && entry.han_script.simplified !== alternate && (
            <Text className="text-sm text-muted-foreground">简: {entry.han_script.simplified}</Text>
          )}
          {entry.han_script.traditional && entry.han_script.traditional !== head && entry.han_script.traditional !== alternate && (
            <Text className="text-sm text-muted-foreground">繁: {entry.han_script.traditional}</Text>
          )}
        </View>
      )}

      {/* Phonetic detail extras */}
      {entry.phonetic_detail && typeof entry.phonetic_detail === 'object' && (
        <View className="mt-3 flex-row flex-wrap gap-x-4 gap-y-1">
          {Object.entries(entry.phonetic_detail).map(([key, value]) => {
            if (key === 'romaji' || key === 'pinyin' || key === 'jyutping') return null;
            if (key === 'pinyin_numeric' || key === 'kana') return null;
            if (key === 'ipa' && value === entry.pronunciation) return null;
            if (typeof value === 'string' && value) {
              return <Text key={key} className="text-sm text-muted-foreground/70">{key}: {value}</Text>;
            }
            return null;
          })}
        </View>
      )}

      {savedMetadata}

      {/* Source line + save button */}
      <View className="mt-4 flex-row items-center justify-between">
        {sourceLine}
        <SaveButton entry={entry} context={saveContext} />
      </View>

      {/* Image Search Sheet */}
      <WebViewSheet
        visible={imageSearch !== null}
        url={imageSearch?.url ?? ''}
        title={t(imageSearch?.titleKey ?? 'action.search_images')}
        onClose={() => setImageSearch(null)}
      />
    </View>
  );
}
