'use client';

import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { DictionaryEntry, SavedWordContext } from '@langplayer/shared';
import { buildImageSearchUrls, buildPlaybackVideoFromContext, formatProficiencyLevel, primaryScale, shouldShowLevel } from '@langplayer/shared';
import { BookmarkCheck, BookOpen, Circle, ExternalLink, Play, Video } from 'lucide-react';
import { SubsSearchPlaybackModal } from '@/components/video/subs-search-playback-modal';
import { levelSubtleClass } from '@/lib/level-colors';
import { SaveButton } from './save-button';
import { SpeakButton } from './speak-button';
import { baseCode, formatPronunciation, getSrsReviewStatus, isLatinPhonetic } from '@langplayer/utils';
import type { SrsReviewStatus } from '@langplayer/utils';
import { useT } from '@/hooks/use-t';
import { useScriptPreference } from '@/hooks/use-script-preference';
import { useGlyphLang } from '@/hooks/use-glyph-lang';
import { RareGlyphText } from '@/components/rare-glyph-text';
import { TokenizedText } from '@/components/tokenized-text';
import { useLanguage } from '@/providers/language-provider';
import { useSavedWordsContext } from '@/providers/saved-words-provider';
import { useSrs } from '@/providers/srs-provider';
import { normalizeInstances } from '@/hooks/use-saved-words';
import { log } from '@/lib/logger';

interface DictionaryEntryCardProps {
  entry: DictionaryEntry;
  /** 'compact' = popup/list view; 'full' = detail page view */
  variant?: 'compact' | 'full';
  /** Called when the card is clicked (navigates to entry detail page) */
  onClick?: (entry: DictionaryEntry) => void;
  /** Popup mode: only the head word is the link to the detail page — tapping
   *  anywhere else on the card (definitions, source, save) does not navigate.
   *  Defaults to false (whole card navigates). */
  headOnlyLink?: boolean;
  popup?: boolean;
  /** The popup header owns this exact entry's headword, audio and bookmark. */
  mergedPopupHeader?: boolean;
  /** Context for the save/bookmark button. Omit to hide (compact) or show (full). */
  saveContext?: SavedWordContext;
  /** Size of the compact card's labeled "Save Word" button. Defaults to 'sm'
   *  (the dictionary popup passes 'xs' for a smaller popup footprint). The
   *  full variant always uses the default size. */
  saveButtonSize?: 'xs' | 'sm' | 'default';
  /** Pre-formatted pronunciation string. Uses centralized formatPronunciation if omitted. */
  pronunciation?: string | null;
  /** ISO 639-1 code of the target language (for script preference + font rendering). */
  l2Code?: string;
  /** ISO 639-1 code of the user's L1 (for SpeakButton language context). */
  l1Code?: string;
  /** WAI-ARIA heading level for the headword (full mode defaults to h1). */
  headingLevel?: 'h1' | 'h2' | 'h3';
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
   * SRS review status supplied by a list container that already owns the SRS
   * store (e.g. the saved-words page). When present the card renders the dot
   * from this value and does NOT subscribe to the shared SRS store context,
   * so an 80-word list re-renders only the row whose status changes.
   * `null` means "looked up, no card".
   */
  srsStatus?: SrsReviewStatus;
}

/**
 * Highlights every occurrence of the saved word's surface form inside the
 * context sentence, mirroring the review page's highlightForm logic
 * (exact-form match) and its highlight styling.
 */
function HighlightForm({ text, form }: { text: string; form?: string }) {
  if (!form) return <>{text}</>;
  const parts = text.split(form);
  if (parts.length === 1) return <>{text}</>;
  return (
    <>
      {parts.map((part, i) => (
        <Fragment key={i}>
          {part}
          {i < parts.length - 1 && (
            <span className="font-bold text-foreground">
              {form}
            </span>
          )}
        </Fragment>
      ))}
    </>
  );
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
  new: 'text-blue-500 fill-blue-500',
  learning: 'text-red-500 fill-red-500',
  review: 'text-green-500 fill-green-500',
};

/** i18n key for a review-status dot's tooltip/aria label. */
const SRS_STATUS_LABEL_KEY: Record<'new' | 'learning' | 'review', string> = {
  new: 'msg.srs_status_new',
  learning: 'msg.srs_status_learning',
  review: 'msg.srs_status_review',
};

/**
 * The SRS review-status dot beside an entry's level badges.
 *
 * A card that receives `srsStatus` from its container renders it directly. A
 * card without one falls back to the shared SRS store — kept in a child
 * component so only cards that need a status subscribe to the store context
 * (ADR-0064).
 */
function SrsStatusDot({
  l2Code,
  entryId,
  srsStatus,
}: {
  l2Code: string;
  entryId: string;
  srsStatus: SrsReviewStatus | undefined;
}) {
  return srsStatus !== undefined
    ? <SrsStatusDotView status={srsStatus} />
    : <SrsStatusDotFromHook l2Code={l2Code} entryId={entryId} />;
}

function SrsStatusDotFromHook({ l2Code, entryId }: { l2Code: string; entryId: string }) {
  const { getCard } = useSrs();
  return <SrsStatusDotView status={getSrsReviewStatus(getCard(l2Code, entryId))} />;
}

function SrsStatusDotView({ status }: { status: SrsReviewStatus }) {
  const t = useT();
  if (!status) return null;
  return (
    <span
      title={t(SRS_STATUS_LABEL_KEY[status])}
      aria-label={t(SRS_STATUS_LABEL_KEY[status])}
      className="flex-shrink-0"
    >
      <Circle className={`h-2.5 w-2.5 ${SRS_STATUS_DOT_CLASSES[status]}`} />
    </span>
  );
}

/** Renders the entry details for a dictionary lookup result — compact in popups, full on detail pages.
 *  No tabs. Use DictionaryEntryTabs to wrap this card with tabbed sections (Examples, DeepSeek, etc.). */
export function DictionaryEntryCard({
  entry,
  variant = 'compact',
  onClick,
  headOnlyLink = false,
  popup = false,
  mergedPopupHeader = false,
  saveContext,
  saveButtonSize,
  pronunciation,
  l2Code,
  l1Code,
  headingLevel = 'h1',
  hideSourceName = false,
  hideGoogleImages = false,
  srsStatus: srsStatusProp,
}: DictionaryEntryCardProps) {
  const t = useT();
  const { l1, l2 } = useLanguage();
  const { getSavedWords } = useSavedWordsContext();
  const { apply, getAlternateScript } = useScriptPreference(l2Code ?? '');
  // SPEC-080: glyph-safe lang for the L2 head/related forms.
  const glyphLang = useGlyphLang(l2Code ?? '');
  const { head, alternate } = apply(entry.head, entry.alternate);
  const [expanded, setExpanded] = useState(false);
  const isFull = variant === 'full';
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

  const scale = primaryScale(l2Code ?? '');
  const levels = entry.levels ?? [];
  // Format each level with its own scale so HSK badges show the year/version
  // (e.g. "HSK:2025 3"); Chinese shows only HSK levels, other languages all.
  const levelBadges = levels
    .filter((l) => l.numeric != null && shouldShowLevel(l, l2Code ?? ''))
    .map((l) => formatProficiencyLevel(l, scale));

  const formattedPron = pronunciation !== undefined
    ? pronunciation
    : formatPronunciation(entry, l2Code ?? '');
  // SPEC-131 R3: Latin/IPA readings take the phonetic face; a kana reading keeps
  // its Japanese stack with that face appended. One decision for both variants.
  const phoneticClass = isLatinPhonetic(formattedPron) ? 'font-ipa' : 'font-ipa-tail';

  const displayAlternate = getAlternateScript({ ...entry, head, alternate });

  const studyMaterials = entry.studyMaterials;

  // ── Saved metadata — shown when this entry is in the user's saved words ──
  // Date + context sentence + context source (video/book) + title.
  const savedRecord = useMemo(
    () => (l2Code ? getSavedWords(l2Code).find((w) => w.id === entry.id) : undefined),
    [getSavedWords, l2Code, entry.id],
  );
  const savedInsts = savedRecord ? normalizeInstances(savedRecord) : [];
  const savedCtx = savedRecord
    ? savedInsts[savedInsts.length - 1]?.context ?? savedRecord.context
    : undefined;
  const saveDateStr = savedRecord?.date
    ? new Date(savedRecord.date).toLocaleDateString(l1Code ?? l1.code)
    : '';
  const contextSentence = savedCtx?.text && savedCtx.text !== entry.head ? savedCtx.text : undefined;
  const hasVideoSource = !!(savedCtx?.youtube_id || savedCtx?.videoTitle);
  const hasTextSource = !!savedCtx?.textTitle;
  const sourceLabel = hasVideoSource
    ? (savedCtx?.videoTitle ? capSourceTitle(savedCtx.videoTitle) : undefined)
    : hasTextSource ? (savedCtx?.textTitle ? capSourceTitle(savedCtx.textTitle) : undefined) : undefined;

  // ── Saved-context playback (SPEC-066) ──
  // When the saved context is from a YouTube video, the source portion of the
  // saved-metadata line is tappable and reopens the shared subs-search playback
  // modal, cued/paused at the saved timestamp. `renderSavedSource` is shared by
  // the compact + full variants (which use different inline icon sizes).
  const [contextPlaying, setContextPlaying] = useState(false);
  const playbackVideo = useMemo(
    () => (savedCtx ? buildPlaybackVideoFromContext(savedCtx) : null),
    [savedCtx],
  );
  const renderSavedSource = (iconClass: 'h-3 w-3' | 'h-4 w-4') => {
    if (!(hasVideoSource || hasTextSource)) return null;
    const Icon = hasVideoSource ? Video : BookOpen;
    const label = sourceLabel ?? null;
    if (playbackVideo) {
      return (
        <>
          {' · '}
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); setContextPlaying(true); }}
            className="inline-flex max-w-full items-center gap-1 align-[-2px] text-muted-foreground transition-colors hover:text-foreground"
            aria-label={t('action.watch')}
            title={label ?? t('action.watch')}
          >
            <Icon className={`inline ${iconClass} flex-shrink-0`} />
            {label && <span className="min-w-0 truncate">{label}</span>}
            <Play className={`inline ${iconClass} flex-shrink-0 text-primary`} />
          </button>
        </>
      );
    }
    return (
      <>
        {' · '}
        <Icon className={`inline ${iconClass} align-[-2px]`} />
        {label && <> {' '}{label}</>}
      </>
    );
  };
  const contextPlaybackModal = playbackVideo ? (
    <SubsSearchPlaybackModal
      videos={[playbackVideo]}
      index={contextPlaying ? 0 : null}
      onIndexChange={(i) => setContextPlaying(i !== null)}
      highlightTerms={savedCtx?.form ? [savedCtx.form] : []}
      autoplay={false}
    />
  ) : null;

  // ── Shared: SRS review-status dot (appears when this entry is a saved word
  // with an SRS card). Uses the shared getSrsReviewStatus and matches the
  // review page's blue/red/green deck-count indicator. Rendered beside the
  // level badges in BOTH compact and full mode.
  const srsDot = l2Code && savedRecord ? (
    <SrsStatusDot l2Code={l2Code} entryId={entry.id} srsStatus={srsStatusProp} />
  ) : null;

  // ── Shared: level badges ──
  const badges = (
    <>
      {levelBadges.map((level, i) => (
        <span
          key={i}
          className={`${levelSubtleClass(level.numeric ?? 0)} ${isFull
            ? 'rounded-md px-2.5 py-1 text-sm font-medium'
            : 'shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium'
          }`}
        >
          {level.short}
        </span>
      ))}
    </>
  );

  // ── Shared: source line ──
  const sourceName = entry.dictionary?.name ?? entry.source;
  const displaySource = sourceName === 'AI-Generated' || sourceName === 'LLM' ? t('label.ai_generated') : sourceName;
  // Language-scoped image search (SPEC-094). The card's own `l2Code` prop is
  // optional on several call sites, so fall back to the routed L2 from the
  // language context — scoping the term to the wrong language is exactly the
  // bug this exists to prevent ("pies" is pastry in English, feet in Spanish).
  const imageSearchL2 = baseCode(l2Code || l2.code);
  const imageSearch = buildImageSearchUrls(entry.head, imageSearchL2);
  const imageLinks = ([['bing-images', imageSearch.bing, 'external.bing_images'],
    ['google-images', imageSearch.google, 'external.google_images']] as const)
    .filter(([key]) => !(hideGoogleImages && key === 'google-images'));
  const sourceLine = (
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      {!hideSourceName && (
        <>
          <BookOpen className="h-3 w-3" />
          <span>{displaySource}</span>
        </>
      )}
      {isFull && onClick && (
        <button
          type="button"
          onClick={() => onClick(entry)}
          className="inline-flex items-center gap-1 hover:text-foreground transition-colors"
          title={t('action.open_in_dictionary')}
        >
          <ExternalLink className="h-3 w-3" />
          <span>{t('action.open_in_dictionary')}</span>
        </button>
      )}
      {/* Both engines, each scoped to the L2 (ADR-0046 2026-10-05 amendment).
          Bing first: it is reachable from mainland China, where Google is not.
          SPEC-126: the compact word card keeps only Bing (hideGoogleImages). */}
      {imageLinks.map(
        ([key, href, titleKey]) => (
          <a
            key={key}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 hover:text-foreground transition-colors"
            title={t(titleKey)}
            onClick={(e) => e.stopPropagation()}
          >
            <ExternalLink className="h-3 w-3" />
            <span>{t(titleKey)}</span>
          </a>
        ),
      )}
      {entry.match_type && entry.match_type !== 'exact' && (
        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400">
          {entry.match_type}
        </span>
      )}
    </div>
  );

  // ── Shared: save button ──
  // Compact cards use the small labeled variant (bookmark + "Save Word") so
  // the touch target is bigger than a bare icon; the full variant keeps the
  // default labeled button. The popup opts into the extra-small size via
  // `saveButtonSize="xs"`.
  const saveBtn = (size: 'xs' | 'sm' | 'icon' | 'popup-icon' | 'default' = 'icon') => saveContext ? (
    <div onClick={(e) => e.stopPropagation()}>
      <SaveButton
        wordId={entry.id}
        head={entry.head}
        partOfSpeech={entry.part_of_speech}
        context={saveContext}
        size={size}
      />
    </div>
  ) : null;

  // ── COMPACT variant ──
  if (!isFull) {
    return (
      <div
        className={`flex flex-col text-sm ${mergedPopupHeader ? '' : 'rounded-lg border bg-card p-3 shadow-sm'} ${
          onClick && !headOnlyLink ? 'transition-colors hover:bg-muted/30 cursor-pointer' : ''
        }`}
        onClick={!headOnlyLink ? () => onClick?.(entry) : undefined}
      >
        {/* Header */}
        <div className="flex items-start gap-2">
          <div className={`flex min-w-0 flex-1 flex-wrap items-center gap-2 ${popup && !mergedPopupHeader && saveContext ? 'min-h-11 content-center' : ''}`}>
            {!mergedPopupHeader && (headOnlyLink && onClick ? (
              /* Popup mode: only the head word navigates to the detail page. */
              <button
                type="button"
                onClick={() => onClick(entry)}
                className="cursor-pointer text-lg font-bold text-foreground hover:underline underline-offset-2"
                lang={glyphLang}
              >
                <RareGlyphText text={head} />
              </button>
            ) : (
              <span className="text-lg font-bold text-foreground" lang={glyphLang}><RareGlyphText text={head} /></span>
            ))}
            {displayAlternate && (
              <span className="text-xs text-muted-foreground" lang={glyphLang}><RareGlyphText text={displayAlternate} /></span>
            )}
            {!mergedPopupHeader && <SpeakButton text={head} l2Code={l2Code ?? ''} size="sm" />}
            {formattedPron && (
              /* SPEC-080 Rule 10: the phonetic row is L2 content, not UI text.
                 Untagged it inherits the L1 UI family — under a zh-Hans UI
                 that is PingFang SC, whose U+0303 is a spacing glyph with no
                 mark anchor, so the French nasal tilde (`ɑ` + U+0303, no
                 precomposed codepoint exists) is drawn *after* the vowel. */
              <span className={`text-sm text-muted-foreground ${phoneticClass}`} lang={glyphLang} dir="ltr">
                {formattedPron}
              </span>
            )}
            {popup && badges}
          </div>
          {(!mergedPopupHeader || srsDot) && (
            <div className="ms-auto flex shrink-0 items-center gap-2">
              {!popup && badges}
              {srsDot}
              {popup && !mergedPopupHeader && saveBtn('popup-icon')}
            </div>
          )}
        </div>

        {popup ? (
          <div className="mt-2">
            {entry.part_of_speech && <p className="text-xs italic text-muted-foreground">{entry.part_of_speech}</p>}
            <div className="leading-relaxed">
              {entry.definitions.slice(0, expanded ? undefined : 3).map((def, i) => (
                <span key={i}>
                  {i > 0 && <span aria-hidden="true"> · </span>}
                  {entry.definitions.length > 1 && <span className="font-semibold text-muted-foreground">{i + 1}. </span>}
                  {def}
                </span>
              ))}
              {entry.definitions.length > 3 && (
                <button type="button" aria-expanded={expanded} className="ms-2 py-1 text-xs font-medium text-highlight-foreground" onClick={() => setExpanded(!expanded)}>
                  {t(expanded ? 'action.show_less' : 'action.show_more')}
                </button>
              )}
            </div>
          </div>
        ) : (entry.part_of_speech || entry.definitions.length > 0) && (
          <p className="mt-2 text-sm leading-snug text-muted-foreground">
            {entry.part_of_speech && (
              <span className="italic">{entry.part_of_speech}{'  '}</span>
            )}
            {entry.definitions.map((def, i) => (
              <span key={i}>
                <span className="font-bold">{i + 1}</span>
                {' '}{def}{i < entry.definitions.length - 1 ? '  ' : ''}
              </span>
            ))}
          </p>
        )}

        {/* Classifiers */}
        {entry.classifier && entry.classifier.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-1">
            <span className="text-[10px] font-medium text-muted-foreground mr-0.5">
              {entry.classifier[0]!.kind === 'measure_word' ? t('label.measure_word') :
               entry.classifier[0]!.kind === 'gender' ? t('label.gender_label') : t('label.noun_class')}
            </span>
            {entry.classifier.map((cl, i) => (
              <span
                key={i}
                className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-xs"
                title={cl.kind === 'measure_word'
                  ? `Measure word: ${cl.traditional} (${cl.reading})`
                  : cl.kind === 'gender'
                    ? `Gender: ${cl.value}`
                    : `Noun class: ${cl.value}`}
              >
                {cl.kind === 'measure_word' ? (
                  <>
                    <span className="font-medium" lang="zh-Hans">{cl.simplified}</span>
                    <span className="text-muted-foreground">{cl.reading}</span>
                  </>
                ) : cl.kind === 'gender' ? (
                  <span className="text-muted-foreground">{cl.value}</span>
                ) : (
                  <span className="text-muted-foreground">{cl.value}</span>
                )}
              </span>
            ))}
          </div>
        )}

        {/* Saved metadata — date, context sentence, source type + title */}
        {savedRecord && (
          <div className="mt-2 text-xs text-muted-foreground">
            <p className="line-clamp-3" lang={glyphLang}>
              <BookmarkCheck className="inline h-3 w-3 align-[-2px]" />
              {' '}
              <span className="whitespace-nowrap">{saveDateStr}</span>
              {(hasVideoSource || hasTextSource) && renderSavedSource('h-3 w-3')}
              {contextSentence && <> · “<HighlightForm text={contextSentence} form={savedCtx?.form} />”</>}
            </p>
          </div>
        )}
        {contextPlaybackModal}

        {/* Footer */}
        {popup ? (
          (sourceName === 'LLM' || sourceName === 'AI-Generated' || entry.source === 'llm' || entry.dictionary?.id === 'llm') &&
          <span className="mt-2 text-xs text-muted-foreground">{t('label.ai_generated')}</span>
        ) : (
          <div className="mt-auto flex items-center gap-2 pt-2 text-[10px]">
            {sourceLine}
            {saveContext && <div className="ml-auto">{saveBtn(saveButtonSize ?? 'sm')}</div>}
          </div>
        )}
      </div>
    );
  }

  // ── FULL variant ──
  const HeadTag = headingLevel;

  // Phonetic detail extras — skip keys already shown as the main pronunciation.
  // Only render the row when at least one extra survives (avoids an empty spacer).
  const phoneticExtras: Array<[string, string]> = entry.phonetic_detail && typeof entry.phonetic_detail === 'object'
    ? Object.entries(entry.phonetic_detail).flatMap(([key, value]) => {
        // Skip keys shown prominently in the header
        if (key === 'romaji' || key === 'pinyin' || key === 'jyutping') return [];
        // Skip raw representations of the already-displayed pronunciation
        if (key === 'pinyin_numeric' || key === 'kana') return [];
        // Skip IPA if it matches the pronunciation already shown
        if (key === 'ipa' && value === entry.pronunciation) return [];
        if (typeof value !== 'string' || !value) return [];
        return [[key, value]];
      })
    : [];

  return (
    <div>
      {/* Header: head + badges, then pronunciation row (matches mobile full) */}
      <div className="mb-3">
        {/* `flex-wrap` is what keeps the level badges inside a narrow card: the head word,
            its traditional form and two HSK badges are all `shrink-0`, so at phone width the
            row used to run past the card's edge and clip the second badge (the grammar
            detail dialog at 380 px). Wrapping moves the badges to their own, right-aligned
            line; at normal widths nothing moves. */}
        <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
          <HeadTag className="shrink-0 text-3xl font-bold" lang={glyphLang}>
            <RareGlyphText text={head} />
          </HeadTag>
          {displayAlternate && (
            <span className="mt-2 shrink-0 text-base text-muted-foreground" lang={glyphLang}>
              <RareGlyphText text={displayAlternate} />
            </span>
          )}
          <div className="flex-1" />
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            {badges}
            {srsDot}
          </div>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-2">
          <SpeakButton text={entry.head} l2Code={l2Code ?? ''} size="default" />
          {formattedPron && (
            <span className={`text-base text-muted-foreground ${phoneticClass}`} lang={glyphLang} dir="ltr">
              {formattedPron}
            </span>
          )}
        </div>
      </div>

      {/* Definitions */}
      {entry.definitions.length > 0 && (
        <div className="mb-6 rounded-lg bg-muted/40 p-4">
          {entry.part_of_speech && (
            <p className="mb-2 text-xs italic text-muted-foreground">{entry.part_of_speech}</p>
          )}
          <ul className="space-y-1.5">
            {entry.definitions.map((def, i) => (
              <li key={i} className="flex items-start gap-2 text-sm leading-relaxed">
                {entry.definitions.length > 1 && (
                  <span className="flex-shrink-0 text-sm text-muted-foreground">
                    {i + 1}.
                  </span>
                )}
                <span>{def}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Classifiers */}
      {entry.classifier && entry.classifier.length > 0 && (
        <div className="mb-6">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {entry.classifier[0]!.kind === 'gender' ? t('title.gender') :
             entry.classifier[0]!.kind === 'measure_word' ? t('title.measure_words') :
             t('title.classifiers')}
          </h3>
          <div className="flex flex-wrap gap-2">
            {entry.classifier.map((cl, i) => (
              <span
                key={i}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary/10 px-2.5 py-1 text-sm"
              >
                {cl.kind === 'measure_word' ? (
                  <>
                    <span className="font-medium" lang="zh-Hans">{cl.simplified}</span>
                    <span className="text-muted-foreground">{cl.reading}</span>
                  </>
                ) : cl.kind === 'gender' ? (
                  <span className="text-muted-foreground">{cl.value}</span>
                ) : (
                  <span className="text-muted-foreground">{cl.value}</span>
                )}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Study material coverage */}
      {studyMaterials && studyMaterials.length > 0 && (
        <div className="mb-6 rounded-lg bg-blue-50/50 p-3 dark:bg-blue-950/20">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {t('title.textbook_appearances')}
          </h3>
          {studyMaterials.map((m, i) => (
            <div key={i} className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-medium text-blue-700 dark:text-blue-300">
                <BookOpen className="h-3.5 w-3.5" />
                <span>{t('label.textbook_format', { material: m.material, book: m.location?.book ?? '', lesson: m.location?.lesson ?? '' })}{m.location?.dialog ? `, ${t('label.dialog')} ${m.location.dialog}` : ''}</span>
              </div>
              {m.example && (
                /* SPEC-114: the textbook example is an L2 reading line — render it
                   through TokenizedText so the learner's script preference
                   (ADR-0019) and phonetics setting apply, and words are tappable
                   for lookup (a stacked popup, like the popup's context sentence). */
                <p className="text-sm">
                  <TokenizedText
                    text={m.example}
                    l2Code={l2Code ?? l2.code}
                  />
                </p>
              )}
              {m.exampleTranslation && (
                <p className="text-sm text-muted-foreground">{m.exampleTranslation}</p>
              )}
              {i < studyMaterials.length - 1 && <hr className="my-2" />}
            </div>
          ))}
        </div>
      )}

      {/* Han script detail — only show whats not already in the header */}
      {entry.han_script && (entry.han_script.traditional || entry.han_script.simplified) && (
        <div className="mb-6 flex gap-4 text-sm text-muted-foreground">
          {entry.han_script.simplified && entry.han_script.simplified !== head && entry.han_script.simplified !== alternate && (
            <span>简: {entry.han_script.simplified}</span>
          )}
          {entry.han_script.traditional && entry.han_script.traditional !== head && entry.han_script.traditional !== alternate && (
            <span>繁: {entry.han_script.traditional}</span>
          )}
        </div>
      )}

      {/* Phonetic detail — skip keys already shown as the main pronunciation */}
      {phoneticExtras.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground/70">
          {phoneticExtras.map(([key, value]) => (
            <span key={key}>{key}: {value}</span>
          ))}
        </div>
      )}

      {/* Saved metadata — date, context sentence, source type + title */}
      {savedRecord && (
        <div className="mb-6 text-sm text-muted-foreground">
          <p className="line-clamp-3" lang={glyphLang}>
            <BookmarkCheck className="inline h-4 w-4 align-[-2px]" />
            {' '}
            <span className="whitespace-nowrap">{saveDateStr}</span>
            {(hasVideoSource || hasTextSource) && renderSavedSource('h-4 w-4')}
            {contextSentence && <> · “<HighlightForm text={contextSentence} form={savedCtx?.form} />”</>}
          </p>
        </div>
      )}
      {contextPlaybackModal}

      {/* Footer source + save */}
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <div className="flex items-center gap-2">
          {sourceLine}
        </div>
        {saveContext && saveBtn('default')}
      </div>
    </div>
  );
}
