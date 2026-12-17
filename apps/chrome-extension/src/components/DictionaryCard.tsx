/**
 * DictionaryCard — Web-parity dictionary lookup card for the extension.
 *
 * Mirrors apps/web's DictionaryPopup + DictionaryEntryCard:
 * - Only the head word navigates to the entry detail page (headOnlyLink), the
 *   rest of the card never navigates.
 * - Loading renders compact entry-card skeletons (not a spinner) so the popup's
 *   shape and fixed top stay stable.
 * - Entries from the shared batch cache render instantly (even for l1 ≠ en),
 *   then hot-swap to L1-translated cards once they arrive.
 * - Supports the collapsible "Context sentence" card and a "Search images" link.
 * - Save/bookmark gated on auth, matching web's redirect-to-login behaviour.
 */

import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import type { LemmatizedToken, DictionaryEntry, SavedWordContext, SavedLexicalItemRecord, SavedLexicalItemInstance } from '@langplayer/shared';
import { formatProficiencyLevel, primaryScale, shouldShowLevel, isHanLanguage, glyphLangTag, buildImageSearchUrls, buildExternalSearchLinks, groupExternalSearchLinks, EXTERNAL_SEARCH_GROUP_TITLES, faviconUrl } from '@langplayer/shared';
import { baseCode, formatPronunciation, getCachedEntries, setCachedEntries, getL1CachedEntries, setL1CachedEntry, subscribeToCache, isLatinPhonetic, mergePopupEntryGroups, buildWordExplainPrompt } from '@langplayer/utils';
import { useSavedWords } from './SavedWordsProvider';
import { languagePlayerPath } from '../web-links';
import {
  dismissPromoForAccount,
  isPromoDismissedForAccount,
  REVIEW_BANNER_PROMO,
} from '../promo-dismissals';
import { renderTaggedText } from '../tagged-text';
import { getAppsSrcUrl } from '@langplayer/shared';
import { API_BASE } from '../api-config';
import { fetchInflectedForms } from '../saved-words';
import { apiFetch } from '../api-fetch';
import { Markdown } from './Markdown';
import { ProBanner } from './ProBanner';
import { Bookmark, BookmarkCheck, BookOpen, Check, ChevronDown, ChevronUp, Copy, Ellipsis, Globe, Image, Loader, Quote, RefreshCw, Sparkles, Video, Volume2, X } from './Icons';
import { Button } from './ui/button';
import { log, logwarn, logerr, t } from '../i18n';
import { applySpeechToUtterance, loadSpeechSettings } from '../extension-settings';
import { languageName } from '../language-names';
import { chatOnce, type ChatTurn } from '../ai-chat';
import { RareGlyphText } from '../rare-glyph';

// ── Types ──────────────────────────────────────────────────────────────────

interface DictionaryCardProps {
  token: LemmatizedToken;
  l1Code: string;
  l2Code: string;
  /** Human-readable L1 name (e.g., "English", "日本語") */
  l1Name?: string;
  /** Human-readable L2 name (e.g., "Japanese", "français") */
  l2Name?: string;
  /** The full subtitle/page line text — used as save context + context sentence. */
  contextText?: string;
  /** Start time of the cue (seconds), used as save context. */
  cueStartTime?: number;
  /** Video/page title, used as save context. */
  videoTitle?: string;
  /** Page URL, used to extract platform/video ID for save context. */
  pageUrl?: string;
  /** Host page title — used as the saved-word `textTitle` (page reader parity:
   *  the dictionary iframe's own document.title is empty, not the page title). */
  pageTitle?: string;
  /** URL of the hyperlink containing the selected token, if any. */
  linkUrl?: string | null;
  /** Navigate to the selected hyperlink without treating the card click as an entry click. */
  onFollowLink?: (href: string) => void;
  /** Subscription state from the parent transcript app (ADR-0034). */
  isPro: boolean;
  subLoading: boolean;
  onClose: () => void;
  /** Called when the user taps Save/Bookmark while logged out — the host
   *  opens the login dialog (web parity: a save requires an account). */
  onRequireLogin?: () => void;
  /** SPEC-135 EXT-25: a backticked L2 span in an AI reply was tapped — open
   *  that word's dictionary (stacked lookup). */
  onLookupWord?: (word: string) => void;
  /** SPEC-135 EXT-25: return from a stacked lookup to the previous word. */
  onBack?: () => void;
}

// ── API ────────────────────────────────────────────────────────────────────

const WEB_APP = 'https://languageplayer.io';

/** Web parity: build the dictionary entry route, encoding CEDICT comma ids as
 *  `~` because commas break route matching (apps/web lib/entry-route.ts). */
function buildEntryRoute(l1: string, l2: string, dictionaryId: string, entryId: string): string {
  const safeId = entryId.replace(/,/g, '~');
  return `${WEB_APP}/${encodeURIComponent(l1)}/${encodeURIComponent(l2)}/dictionary/entry/${encodeURIComponent(dictionaryId)}/${encodeURIComponent(safeId)}`;
}
type FollowUpKind = 'inflection' | 'morphemes' | 'etymology' | 'syntax' | 'synonyms' | 'examples';
const FOLLOW_UPS: Array<{ kind: FollowUpKind; labelKey: string }> = [
  { kind: 'inflection', labelKey: 'inflection' },
  { kind: 'morphemes', labelKey: 'morphemes' },
  { kind: 'etymology', labelKey: 'etymology' },
  { kind: 'syntax', labelKey: 'syntax' },
  { kind: 'synonyms', labelKey: 'synonyms' },
  { kind: 'examples', labelKey: 'examples' },
];

/** SPEC-135 EXT-22: one bubble in the popup's AI chat transcript. */
interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  /** Display text: the typed question, or the preset label for a preset turn. */
  text: string;
  /** What is sent to the model for this turn (the full preset/free-form prompt). */
  prompt: string;
  presetKey?: FollowUpKind;
  failed?: boolean;
}

async function fetchEntries(
  text: string,
  l2Code: string,
  l1Code: string,
  signal: AbortSignal,
): Promise<DictionaryEntry[]> {
  const res = await apiFetch(`${API_BASE}/dictionary/lookup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, l2: baseCode(l2Code), l1: l1Code }),
    signal,
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  return (data.results ?? []) as DictionaryEntry[];
}

/**
 * Exact batch lookup: one `/dictionary/lookup-batch` request for several
 * lookup texts. SQL-exact by design (no fuzzy match, no LLM generation), which
 * is what makes alternative lemma analyses safe to look up (SPEC-132 G3).
 * Routed through the background relay like every other extension request.
 */
async function fetchBatchEntries(
  texts: string[],
  l2Code: string,
  signal: AbortSignal,
): Promise<Record<string, DictionaryEntry[]>> {
  const res = await apiFetch(`${API_BASE}/dictionary/lookup-batch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ words: texts.map((text) => ({ text, l2: l2Code })) }),
    signal,
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  return (data.results ?? {}) as Record<string, DictionaryEntry[]>;
}

/** Authoritative empty batch results, keyed `${l2}:${text}`. The shared cache
 *  keeps its own negative cache, but it is module-private and this iframe has
 *  its own copy — mirror it so an unindexed analysis is not re-requested on
 *  every popup open (SPEC-135 EXT-2). */
const negativeTextMisses = new Set<string>();

/** Extract a YouTube video ID from a URL if present. */
function extractYoutubeId(url: string): string | undefined {
  const m = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
  return m?.[1];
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

/** Map a CSV i18n key to the extension's flat chrome.i18n key (dots are not
 *  allowed in Chrome message keys): `external.baidu_baike` → `baiduBaike`. */
function flatI18nKey(csvKey: string): string {
  const segment = csvKey.split('.').pop() ?? csvKey;
  const parts = segment.split('_');
  return parts[0] + parts.slice(1).map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join('');
}

/** Highlights every occurrence of the saved word's surface form inside the
 *  context sentence, mirroring apps/web's DictionaryEntryCard HighlightForm. */
function HighlightForm({ text, form }: { text: string; form?: string }) {
  if (!form) return <>{text}</>;
  const parts = text.split(form);
  if (parts.length === 1) return <>{text}</>;
  return (
    <>
      {parts.map((part, i) => (
        <React.Fragment key={i}>
          {part}
          {i < parts.length - 1 && <span className="lpv-dict-saved-hit">{form}</span>}
        </React.Fragment>
      ))}
    </>
  );
}

// ── Loading skeleton (matches apps/web DictionaryEntryCardSkeleton) ─────────

function EntryCardSkeleton() {
  return (
    <div className="lpv-dict-skeleton" aria-busy="true" aria-hidden="true">
      <div className="lpv-dict-skeleton-head">
        <span className="lpv-dict-skeleton-bar" style={{ width: '6rem' }} />
        <span className="lpv-dict-skeleton-bar" style={{ width: '4rem' }} />
        <span className="lpv-dict-skeleton-badge" />
      </div>
      <div className="lpv-dict-skeleton-defs">
        <span className="lpv-dict-skeleton-bar" style={{ width: '100%' }} />
        <span className="lpv-dict-skeleton-bar" style={{ width: '80%' }} />
        <span className="lpv-dict-skeleton-bar" style={{ width: '66%' }} />
      </div>
      <div className="lpv-dict-skeleton-foot">
        <span className="lpv-dict-skeleton-bar" style={{ width: '5rem' }} />
        <span className="lpv-dict-skeleton-btn" />
      </div>
    </div>
  );
}

// ── Collapsible context sentence (matches apps/web ContextSentenceCard) ─────

interface ContextCardProps {
  contextText: string;
  l1Code: string;
  l2Code: string;
}

function ContextSentenceCard({ contextText, l1Code, l2Code }: ContextCardProps) {
  const [translation, setTranslation] = useState<string | null>(null);
  const [translating, setTranslating] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const fetchedRef = useRef(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const canTranslate = baseCode(l1Code) !== baseCode(l2Code);

  // The card is mounted only while the "Context sentence" toggle is open, so
  // fetch the L1 translation on mount (web fetches when the card expands).
  const fetchTranslation = useCallback(() => {
    if (fetchedRef.current || !canTranslate) return;
    fetchedRef.current = true;
    setTranslating(true);
    apiFetch(`${API_BASE}/translate_array`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ texts: [contextText], l1: l1Code, l2: l2Code }),
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        const value = Array.isArray(data.translated_texts) ? data.translated_texts[0] : undefined;
        setTranslation(value && value !== contextText ? value : null);
      })
      .catch((err: any) => {
        logwarn('[DICT] context translation failed', { message: err?.message });
        setTranslation(null);
      })
      .finally(() => setTranslating(false));
  }, [contextText, l1Code, l2Code, canTranslate]);

  useEffect(() => { fetchTranslation(); }, [fetchTranslation]);

  // Close the text-action menu on outside click / Escape.
  useEffect(() => {
    if (!menuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false); };
    document.addEventListener('mousedown', onDocClick, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const copyText = useCallback(() => {
    navigator.clipboard?.writeText(contextText).catch(() => {});
    setMenuOpen(false);
  }, [contextText]);

  const speakText = useCallback(() => {
    window.speechSynthesis?.cancel();
    const utterance = new SpeechSynthesisUtterance(contextText);
    loadSpeechSettings().then((speech) => {
      applySpeechToUtterance(utterance, baseCode(l2Code), speech);
      window.speechSynthesis?.speak(utterance);
    });
    setMenuOpen(false);
  }, [contextText, l2Code]);

  const translateText = useCallback(() => {
    fetchTranslation();
    setMenuOpen(false);
  }, [fetchTranslation]);

  return (
    <div className="lpv-dict-context">
      <div className="lpv-dict-context-top">
        <p className="lpv-dict-context-l2" dir="auto">{contextText}</p>
        {/* Text-action menu (apps/web TextActionMenu parity): copy · speak ·
            translate, beside the sentence rather than beside the toggle. */}
        <div className="lpv-dict-context-menu" ref={menuRef}>
          <button
            type="button"
            className="lpv-dict-context-menu-trigger"
            onClick={(e) => { e.stopPropagation(); setMenuOpen((v) => !v); }}
            aria-expanded={menuOpen}
            aria-label={t('actions')}
            title={t('actions')}
          >
            <Ellipsis size={14} />
          </button>
          {menuOpen && (
            <div className="lpv-dict-context-menu-pop" role="menu">
              <button type="button" role="menuitem" onClick={copyText}>{t('copy')}</button>
              <button type="button" role="menuitem" onClick={speakText}>{t('speak')}</button>
              {canTranslate && <button type="button" role="menuitem" onClick={translateText}>{t('translate')}</button>}
            </div>
          )}
        </div>
      </div>
      {canTranslate && (translating ? (
        <span className="lpv-dict-context-loading"><Loader size={12} /> {t('translating')}</span>
      ) : translation ? (
        <p className="lpv-dict-context-l1">{translation}</p>
      ) : null)}
    </div>
  );
}

// ── Entry card (head-only link, matches apps/web compact DictionaryEntryCard) ─

interface EntryRowProps {
  entry: DictionaryEntry;
  l1Code: string;
  l2Code: string;
  tokenForm: string;
  contextText?: string;
  cueStartTime?: number;
  videoTitle?: string;
  pageUrl?: string;
  pageTitle?: string;
  /** Opens the login dialog when the user taps Save while logged out. */
  onRequireLogin?: () => void;
  /** SPEC-133 C2 — review hand-off banner, shown only under the first entry's
   *  save button and only after the word has been saved. */
  showReviewPromo?: boolean;
  onDismissReviewPromo?: () => void;
}

const EntryRow: React.FC<EntryRowProps> = React.memo(({ entry, l1Code, l2Code, tokenForm, contextText, cueStartTime, videoTitle, pageUrl, pageTitle, onRequireLogin, showReviewPromo, onDismissReviewPromo }) => {
  const { savedWords, saveWord, removeSavedWord, isLoggedIn, loading: wordsLoading } = useSavedWords();
  const [saving, setSaving] = useState(false);

  const dictId = entry.dictionary?.id ?? 'llm';
  const listCurrent = `${dictId}-${entry.id}`;
  const webAppUrl = `${buildEntryRoute(l1Code, l2Code, dictId, entry.id)}?listCurrent=${encodeURIComponent(listCurrent)}`;
  const l2Base = baseCode(l2Code);
  const formattedPronunciation = formatPronunciation(entry, l2Base);
  const levelBadges = (entry.levels ?? [])
    .filter((level) => level.numeric != null && shouldShowLevel(level, l2Base))
    .map((level) => formatProficiencyLevel(level, primaryScale(l2Base)));

  // ── Alternate script display (matches apps/web useScriptPreference) ──────
  const [useTraditional, setUseTraditional] = useState(false);
  useEffect(() => {
    chrome.storage.local.get('useTraditional').then((result) => {
      setUseTraditional(result.useTraditional === true);
    }).catch(() => {});
  }, []);
  const isHanScript = l2Base === 'vi' || l2Base === 'ko';
  const isChinese = isHanLanguage(l2Base);
  const glyphLang = glyphLangTag(l2Base, useTraditional);
  let displayHead = entry.head;
  let displayAlternate: string | null = entry.alternate ?? null;
  if (useTraditional && isChinese && displayAlternate && displayAlternate !== displayHead) {
    const swapped = displayHead;
    displayHead = displayAlternate;
    displayAlternate = swapped;
  }
  if (isHanScript && entry.han_script?.han) {
    displayAlternate = entry.han_script.han;
  } else if (!(isChinese && displayAlternate && displayAlternate !== displayHead)) {
    displayAlternate = null;
  }

  const isSaved = isLoggedIn && (savedWords[l2Code] || []).some(w => w.id === entry.id);

  // ── Saved metadata (apps/web DictionaryEntryCard parity) ──
  // When this entry is a saved word, show the CONTEXT it was saved from — date,
  // source (video/book), and the highlighted context sentence — so the learner
  // sees where the word was encountered, not just the current lookup context.
  const savedRecord = isLoggedIn
    ? ((savedWords[l2Code] || []).find(w => w.id === entry.id) as SavedLexicalItemRecord | undefined)
    : undefined;
  const rawCtx = savedRecord?.context;
  const savedInsts: SavedLexicalItemInstance[] = savedRecord?.instances?.length
    ? savedRecord.instances
    : (rawCtx ? [{ form: rawCtx.form, timestamp: savedRecord!.date, context: rawCtx }] : []);
  const savedCtx = savedInsts[savedInsts.length - 1]?.context ?? rawCtx;
  const saveDateStr = savedRecord?.date
    ? new Date(savedRecord.date).toLocaleDateString(l1Code)
    : '';
  const contextSentence = savedCtx?.text && savedCtx.text !== entry.head ? savedCtx.text : undefined;
  const hasVideoSource = !!(savedCtx?.youtube_id || savedCtx?.videoTitle);
  const hasTextSource = !!savedCtx?.textTitle;
  const sourceLabel = hasVideoSource
    ? (savedCtx?.videoTitle ? capSourceTitle(savedCtx.videoTitle) : undefined)
    : hasTextSource ? (savedCtx?.textTitle ? capSourceTitle(savedCtx.textTitle) : undefined) : undefined;
  // SPEC-135 EXT-29: the saved source reopens the video at the saved timestamp
  // (web saved-context playback parity). Opens on YouTube in a new tab — the
  // extension has no embedded player.
  const savedPlaybackUrl = savedCtx?.youtube_id
    ? `https://www.youtube.com/watch?v=${encodeURIComponent(savedCtx.youtube_id)}${typeof savedCtx.starttime === 'number' ? `&t=${Math.max(0, Math.floor(savedCtx.starttime))}` : ''}`
    : null;

  const handleSave = useCallback(async (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    // Web parity: a save needs an account. Log it so "save does nothing" is
    // diagnosable, and let the optimistic store update + PUT run when authed.
    if (wordsLoading) {
      logwarn('[SAVE] click ignored while saved-words still loading');
      return;
    }
    if (!isLoggedIn) {
      log('[SAVE] not logged in — prompting login (web parity: save needs an account)');
      onRequireLogin?.();
      return;
    }

    setSaving(true);
    try {
      if (isSaved) {
        await removeSavedWord(l2Code, entry.id);
      } else {
        const allForms = await fetchInflectedForms(entry.head, l2Code);
        const youtubeId = pageUrl ? extractYoutubeId(pageUrl) : undefined;
        // The dictionary runs in the extension iframe where document.title is
        // empty — use the host page title (passed by the page content script).
        const title = pageTitle || document.title;
        const record = {
          id: entry.id,
          forms: allForms,
          date: Date.now(),
          context: {
            form: tokenForm,
            text: contextText || tokenForm,
            textTitle: title,
            starttime: cueStartTime,
            youtube_id: youtubeId,
            videoTitle,
          } as SavedWordContext,
          instances: [{
            timestamp: Date.now(),
            form: tokenForm,
            context: {
              form: tokenForm,
              text: contextText || tokenForm,
              textTitle: title,
              starttime: cueStartTime,
              youtube_id: youtubeId,
              videoTitle,
            } as SavedWordContext,
          }],
        };
        log('[SAVE] saving word:', JSON.stringify(record, null, 2));
        await saveWord(l2Code, record as any);
      }
    } catch (err: any) {
      logerr('[SAVE] save failed', err?.message ?? String(err));
    } finally {
      setSaving(false);
    }
  }, [entry, isLoggedIn, wordsLoading, isSaved, l2Code, tokenForm, contextText, cueStartTime, videoTitle, pageUrl, pageTitle, saveWord, removeSavedWord, onRequireLogin]);

  const handleSpeak = useCallback((event: React.MouseEvent) => {
    event.stopPropagation();
    window.speechSynthesis?.cancel();
    const utterance = new SpeechSynthesisUtterance(displayHead);
    loadSpeechSettings().then((speech) => {
      applySpeechToUtterance(utterance, l2Base, speech);
      window.speechSynthesis?.speak(utterance);
    });
  }, [displayHead, l2Base]);

  const openEntry = useCallback(() => {
    window.open(webAppUrl, '_blank', 'noopener,noreferrer');
  }, [webAppUrl]);

  return (
    <div className="lpv-dict-entry-row lpv-dict-entry-card">
      <div className="lpv-dict-entry">
        <div className="lpv-dict-entry-header">
          {/* Head word is the ONLY link to the detail page (web headOnlyLink). */}
          <button
            type="button"
            className="lpv-dict-head lpv-dict-head-link"
            lang={glyphLang}
            title={t('openInDictionary')}
            onClick={(e) => { e.stopPropagation(); openEntry(); }}
          >
            <RareGlyphText text={displayHead} />
          </button>
          {displayAlternate && (
            <span className="lpv-dict-alternate" lang={glyphLang}>{displayAlternate}</span>
          )}
          <button className="lpv-dict-speak" type="button" onClick={handleSpeak} title={t('speak')} aria-label={t('speak')}>
            <Volume2 size={14} />
          </button>
          {formattedPronunciation && (
            /* SPEC-131: Latin/IPA readings take the phonetic face; a kana
               reading keeps the UI face and appends it (lpv-ipa-tail). */
            <span
              className={`lpv-dict-pron-small ${isLatinPhonetic(formattedPronunciation) ? 'lpv-ipa' : 'lpv-ipa-tail'}`}
              lang={glyphLang}
              dir="ltr"
            >
              {formattedPronunciation}
            </span>
          )}
          {levelBadges.length > 0 && (
            <span className="lpv-dict-entry-badges">
              {levelBadges.map((level, i) => (
                <span
                  key={i}
                  className="lpv-dict-level"
                  style={{ backgroundColor: `${level.hexColor}1A`, color: level.hexColor }}
                >
                  {level.short}
                </span>
              ))}
            </span>
          )}
        </div>
        {(entry.part_of_speech || entry.definitions?.length) && (
          <div className="lpv-dict-def">
            {entry.part_of_speech && <em>{entry.part_of_speech}</em>}
            {entry.definitions?.map((definition, index) => (
              <span key={index}>{entry.part_of_speech || index > 0 ? '  ' : ''}<strong>{index + 1}</strong> <RareGlyphText text={definition} /></span>
            ))}
          </div>
        )}
        {/* Classifiers (measure word / gender / noun class) — apps/web parity */}
        {entry.classifier && entry.classifier.length > 0 && (
          <div className="lpv-dict-classifiers">
            <span className="lpv-dict-classifier-label">
              {entry.classifier[0]!.kind === 'measure_word' ? t('measureWord')
                : entry.classifier[0]!.kind === 'gender' ? t('genderLabel')
                : t('nounClass')}
            </span>
            {entry.classifier.map((cl, i) => (
              <span
                key={i}
                className="lpv-dict-classifier"
                title={cl.kind === 'measure_word'
                  ? `${t('measureWord')} ${cl.traditional} (${cl.reading})`
                  : cl.kind === 'gender' ? `${t('genderLabel')} ${cl.value}` : `${t('nounClass')} ${cl.value}`}
              >
                {cl.kind === 'measure_word' ? (
                  <>
                    <span className="lpv-dict-classifier-item" lang="zh-Hans">{cl.simplified}</span>
                    <span className="lpv-dict-classifier-reading">{cl.reading}</span>
                  </>
                ) : (
                  <span className="lpv-dict-classifier-value">{cl.value}</span>
                )}
              </span>
            ))}
          </div>
        )}
        {/* Saved metadata — date, source, and the saved context sentence
            (apps/web DictionaryEntryCard parity). */}
        {savedRecord && (
          <p className="lpv-dict-saved-meta" lang={glyphLang}>
            <BookmarkCheck size={12} className="lpv-dict-saved-meta-icon" />
            <span className="lpv-dict-saved-date">{saveDateStr}</span>
            {(hasVideoSource || hasTextSource) && (
              <>
                <span className="lpv-dict-saved-sep">·</span>
                {hasVideoSource
                  ? <Video size={12} className="lpv-dict-saved-meta-icon" />
                  : <BookOpen size={12} className="lpv-dict-saved-meta-icon" />}
                {sourceLabel && (savedPlaybackUrl ? (
                  <a
                    className="lpv-dict-saved-source lpv-dict-saved-source-link"
                    href={savedPlaybackUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={savedCtx?.videoTitle || sourceLabel}
                  >{sourceLabel}</a>
                ) : (
                  <span className="lpv-dict-saved-source">{sourceLabel}</span>
                ))}
              </>
            )}
            {contextSentence && (
              <>
                <span className="lpv-dict-saved-sep">·</span>
                <span className="lpv-dict-saved-context">“<HighlightForm text={contextSentence} form={savedCtx?.form} />”</span>
              </>
            )}
          </p>
        )}
        <div className="lpv-dict-entry-footer">
          <div className="lpv-dict-entry-footer-left">
            <span className="lpv-dict-source">{entry.dictionary?.name ?? entry.source ?? ''}</span>
            {entry.match_type && entry.match_type !== 'exact' && (
              <span className="lpv-dict-match-type">{entry.match_type}</span>
            )}
            {/* SPEC-135 EXT-27: both engines, each scoped to the L2, Bing
                first (ADR-0046: Google is blocked in mainland China, so the
                reachable engine must be the first/only-safe path). */}
            {(() => {
              const images = buildImageSearchUrls(entry.head, baseCode(l2Code));
              return [
                { key: 'bing', labelKey: 'bingImages', url: images.bing },
                { key: 'google', labelKey: 'googleImages', url: images.google },
              ].map((engine) => (
                <a
                  key={engine.key}
                  href={engine.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="lpv-dict-images-link"
                  onClick={(event) => event.stopPropagation()}
                >
                  <Image size={12} /> {t(engine.labelKey)}
                </a>
              ));
            })()}
          </div>
          <button
            onClick={handleSave}
            disabled={saving || wordsLoading}
            className={`lpv-entry-save-btn ${isSaved ? 'lpv-entry-save-btn-saved' : ''}`}
            title={isSaved ? t('removeFromSaved') : t('save')}
            aria-label={isSaved ? t('removeFromSaved') : t('save')}
          >
            {saving ? <Loader size={14} /> : isSaved ? <BookmarkCheck size={14} /> : <Bookmark size={14} />}
            <span className="lpv-entry-save-label">{isSaved ? t('saved') : t('save')}</span>
          </button>
        </div>

        {/* SPEC-133 C2 — the review hand-off, directly under the Save button and
            only once the word is actually saved (so "your saved words" is true).
            Dismissible for good, per account, `browser` scope. */}
        {showReviewPromo && isSaved && (
          <div className="lpv-dict-review-promo" role="note">
            <p className="lpv-dict-review-promo-text">
              {renderTaggedText(t('saveReviewAnywhere'), {
                web: (chunks) => (
                  <a
                    href={languagePlayerPath(l1Code, l2Code, 'review')}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="lpv-dict-review-promo-link"
                  >
                    {chunks}
                  </a>
                ),
                mobile: (chunks) => (
                  <a
                    href={getAppsSrcUrl('ext-review-banner', 'mobile')}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="lpv-dict-review-promo-link"
                  >
                    {chunks}
                  </a>
                ),
              })}
            </p>
            <button
              type="button"
              onClick={onDismissReviewPromo}
              className="lpv-dict-review-promo-dismiss"
              aria-label={t('dismissPromo')}
              title={t('dismissPromo')}
            >
              ×
            </button>
          </div>
        )}
      </div>
    </div>
  );
});
EntryRow.displayName = 'EntryRow';

// ── Main Card ──────────────────────────────────────────────────────────────

export const DictionaryCard: React.FC<DictionaryCardProps> = ({
  token,
  l1Code,
  l2Code,
  l1Name,
  l2Name,
  contextText,
  cueStartTime,
  videoTitle,
  pageUrl,
  pageTitle,
  linkUrl,
  onFollowLink,
  isPro,
  subLoading,
  onClose,
  onRequireLogin,
  onLookupWord,
  onBack,
}) => {
  const [entries, setEntries] = useState<DictionaryEntry[]>([]);

  // SPEC-133 C2 — dismissal state for the review banner. `null` while it is
  // being read, so the banner cannot flash before it hides.
  const [reviewPromoDismissed, setReviewPromoDismissed] = useState<boolean | null>(null);
  useEffect(() => {
    let cancelled = false;
    isPromoDismissedForAccount(REVIEW_BANNER_PROMO)
      .then((dismissed) => {
        if (!cancelled) setReviewPromoDismissed(dismissed);
      })
      .catch(() => {
        if (!cancelled) setReviewPromoDismissed(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const dismissReviewPromo = useCallback(() => {
    setReviewPromoDismissed(true);
    void dismissPromoForAccount(REVIEW_BANNER_PROMO);
  }, []);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const { savedWords, saveWord, removeSavedWord, isLoggedIn, loading: wordsLoading } = useSavedWords();
  // SPEC-131: the header's reading is tagged like EntryRow's. The traditional
  // Han toggle is passed as false on purpose — it selects Han glyph variants,
  // and ja (the only kana reading) is exempt from that mapping (SPEC-080 R3).
  const phoneticLang = glyphLangTag(baseCode(l2Code), false);

  // L1/L2 display names for the AI prompts. Web resolves these from the
  // language pair (`languageName(l2, l1)`); the extension's props are optional
  // and were never supplied, which is why the prompt used to contain the
  // literal "undefined" (SPEC-135 EXT-23).
  const l2DisplayName = l2Name || languageName(l2Code, l1Code);
  const l1DisplayName = l1Name || languageName(l1Code, l1Code);

  // The extension's chrome.i18n messages use Chrome's `$name$` placeholders,
  // while the shared prompt builders fill `{name}` (the CSV form). Normalize
  // the template before handing it to the builder.
  const rawTemplate = useCallback(
    (key: string) => t(key).replace(/\$(\w+)\$/g, '{$1}'),
    [],
  );
  // SPEC-135 EXT-26: the same curated per-language external-search set the web
  // popup shows (Wikipedia/Wiktionary/Jisho/汉典/Baidu Baike/…), grouped in the
  // spec's Images → Reference → Dictionaries order.
  const externalSearchGroups = useMemo(() => {
    try {
      const links = buildExternalSearchLinks({
        term: token.text,
        l1Code,
        l2Code: baseCode(l2Code),
        l2Name: l2DisplayName,
        l2Han: isHanLanguage(baseCode(l2Code)),
        l1Han: isHanLanguage(l1Code),
      });
      return groupExternalSearchLinks(links);
    } catch {
      return [];
    }
  }, [token.text, l1Code, l2Code, l2DisplayName]);

  // ── Explain / AI chat state (SPEC-135 EXT-22) ──
  const [showExplain, setShowExplain] = useState(false);
  /** SPEC-135 EXT-26: collapsible External Search panel (web popup parity). */
  const [showExternalSearch, setShowExternalSearch] = useState(false);
  /** SPEC-086 §8: collapsible context sentence, independent of External Search;
   *  both toggles sit side by side (web popup parity). */
  const [showContextSentence, setShowContextSentence] = useState(false);
  /** Multi-turn chat transcript: initial explanation, preset aspects and
   *  free-form questions all live in one conversation so follow-ups keep the
   *  word/context grounding (web AiExplanation parity). */
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [chatBusy, setChatBusy] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  /** Which reply's copy button shows the check, for 1.5 s (web
   *  `AiExplanation` shows the same confirmation). */
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [cacheVersion, setCacheVersion] = useState(0);

  useEffect(() => subscribeToCache(() => setCacheVersion((v) => v + 1)), []);
  // Surface a cacheVersion bump re-render (e.g. an L1 entry arriving from
  // another surface) without re-fetching.
  void cacheVersion;

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setEntries([]);
    const startedAt = performance.now();

    log('Dictionary lookup for:', token.text, token.lemmas.map(l => l.lemma));

    const search = async () => {
      const l2 = baseCode(l2Code);
      // Every lemma analysis in the tokenizer's order, then the clicked
      // surface form last (SPEC-125 + SPEC-132; web parity). `lemma[0]` is the
      // tokenizer's primary analysis (ARCH-016).
      const lemmaTexts = token.lemmas
        .map((l) => l.lemma)
        .filter((t, i, a) => !!t && a.indexOf(t) === i);
      const texts = [...lemmaTexts, token.text].filter((t, i, a) => a.indexOf(t) === i);
      const primaryText = lemmaTexts[0] ?? token.text;
      const isSurface = (text: string) => text === token.text;

      // One entry group per lookup text, read without short-circuiting: a
      // lemma's cards must never replace the clicked surface form's own cards
      // (SPEC-125), and a second analysis must not be dropped (SPEC-132).
      const groups = new Map<string, DictionaryEntry[]>();
      const readCache = (text: string) =>
        getCachedEntries(l2, text) ?? getCachedEntries(l2Code, text) ?? [];
      for (const text of texts) groups.set(text, [...readCache(text)]);
      const cacheHit = texts.every((text) => (groups.get(text) ?? []).length > 0);

      const stampMatchTypes = () => {
        for (const text of texts) {
          for (const entry of groups.get(text) ?? []) {
            if (!entry.match_type) entry.match_type = isSurface(text) ? 'exact' : 'lemma';
          }
        }
      };

      // Paint the merged list. The merge is the shared
      // `mergePopupEntryGroups` (SPEC-132), so tokenizer order, surface-last
      // and dedupe-by-id cannot drift from web/mobile.
      const publish = (source: string, entries?: DictionaryEntry[]) => {
        stampMatchTypes();
        const merged = entries ?? mergePopupEntryGroups(texts.map((text) => groups.get(text) ?? []));
        if (cancelled) return merged;
        setEntries(merged);
        setLoading(false);
        // SPEC-125 G6 / SPEC-132 G8 / SPEC-135 EXT-4: which lemma text
        // produced which card, mirroring the web POPUP-LOOKUP line.
        log(`🎙 POPUP-LOOKUP word=${JSON.stringify(token.text)} primary=${JSON.stringify(primaryText)} lemmas=${JSON.stringify(lemmaTexts)} pron=${JSON.stringify(token.pronunciation ?? null)} entries=${JSON.stringify(merged.map((e) => ({ id: e.id, head: e.head })))} groups=${JSON.stringify(texts.map((text) => ({ text, entries: (groups.get(text) ?? []).map((e) => ({ id: e.id, head: e.head })) })))} source=${source}`);
        return merged;
      };

      // 1. Exact batch for the texts the shared cache does not know. The batch
      //    is SQL-exact, so a secondary analysis adds nothing instead of a
      //    generated card; an authoritative miss is remembered locally so it
      //    is not re-requested on every popup open (SPEC-135 EXT-2).
      const missing = texts.filter(
        (text) => !negativeTextMisses.has(`${l2}:${text}`) && (groups.get(text) ?? []).length === 0,
      );
      if (missing.length > 0) {
        try {
          const results = await fetchBatchEntries(missing, l2, controller.signal);
          if (!cancelled) {
            for (const text of missing) {
              const entries = results[text] ?? [];
              if (entries.length > 0) {
                groups.set(text, entries);
                setCachedEntries(l2, text, entries);
                negativeTextMisses.delete(`${l2}:${text}`);
              } else {
                negativeTextMisses.add(`${l2}:${text}`);
              }
            }
          }
        } catch (err) {
          if (!cancelled) logwarn('[DICT] batch lookup failed; painting from the shared cache', err);
        }
      }

      if (cancelled) return;
      publish(cacheHit ? 'cache' : 'batch');
      log('[DICT] lookup first paint', {
        cacheHit,
        l1: l1Code,
        entries: texts.reduce((n, text) => n + (groups.get(text) ?? []).length, 0),
        ms: Math.round(performance.now() - startedAt),
      });

      // 2. The rich chain (exact → lemma → fuzzy → LLM) runs for the PRIMARY
      //    analysis only, so a word missing from the dictionary still gets a
      //    card without one generation per alternative reading (SPEC-132 G3 /
      //    G4). Its response is already L1-translated when l1 ≠ en.
      const richL1Entries = new Map<string, DictionaryEntry>();
      if ((groups.get(primaryText) ?? []).length === 0) {
        try {
          const results = await fetchEntries(primaryText, l2Code, l1Code, controller.signal);
          if (!cancelled && results.length > 0) {
            groups.set(primaryText, results);
            setCachedEntries(l2, primaryText, results);
            if (l1Code !== 'en') {
              for (const entry of results) {
                if (entry.id) {
                  richL1Entries.set(entry.id, entry);
                  setL1CachedEntry(l2, l1Code, entry);
                }
              }
            }
            publish('rich');
          }
        } catch {
          // Keep whatever the exact lookup produced.
        }
      }

      // 3. Non-English L1: translate every group that contributed cards, by
      //    entry id, without blocking the cards already painted. A partially
      //    warm L1 cache is completed instead of rendered as-is (SPEC-125 /
      //    SPEC-132; SPEC-135 EXT-3).
      if (l1Code !== 'en' && !cancelled) {
        const contributing = texts.filter((text) => (groups.get(text) ?? []).length > 0);
        const l1ById = new Map<string, DictionaryEntry>(richL1Entries);
        const ids = contributing.flatMap((text) =>
          (groups.get(text) ?? []).map((entry) => entry.id).filter(Boolean),
        ) as string[];
        for (const entry of getL1CachedEntries(l2, l1Code, ids)) {
          if (entry.id) l1ById.set(entry.id, entry);
        }
        for (const text of contributing) {
          if (cancelled) break;
          const needsFetch = (groups.get(text) ?? []).some(
            (entry) => entry.id && !l1ById.has(entry.id) && !richL1Entries.has(entry.id),
          );
          if (!needsFetch) continue;
          try {
            const results = await fetchEntries(text, l2Code, l1Code, controller.signal);
            if (cancelled || results.length === 0) continue;
            for (const entry of results) {
              if (entry.id) l1ById.set(entry.id, entry);
              setL1CachedEntry(l2, l1Code, entry);
            }
          } catch {
            // Keep the English cards for this text.
          }
        }
        if (!cancelled) {
          const translated = mergePopupEntryGroups(
            texts.map((text) =>
              (groups.get(text) ?? []).map((entry) => {
                const l1Entry = entry.id ? l1ById.get(entry.id) : undefined;
                if (!l1Entry) return entry;
                if (!l1Entry.match_type) l1Entry.match_type = entry.match_type;
                return l1Entry;
              }),
            ),
          );
          publish('l1', translated);
          log('[DICT] L1 definitions swapped in', {
            l1: l1Code,
            entries: l1ById.size,
            ms: Math.round(performance.now() - startedAt),
          });
        }
      }
    };

    search().catch((err) => {
      if (!cancelled && err.name !== 'AbortError') {
        logerr('Dictionary lookup error:', err);
        setError(err?.message ?? t('lookupFailed'));
        setLoading(false);
      }
    });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [token, l1Code, l2Code]);

  // SPEC-135 EXT-25: a multi-word selection also yields canonical phrase cards
  // from /extract-phrases (web selection popup parity). Each phrase is looked up
  // through the normal dictionary chain; the cards render below the entries.
  const [phraseCards, setPhraseCards] = useState<DictionaryEntry[]>([]);
  const [phraseLoading, setPhraseLoading] = useState(false);
  useEffect(() => {
    setPhraseCards([]);
    // Selections arrive as lemma-less tokens; single words use the normal card.
    if (token.lemmas.length > 0 || !token.text.trim().includes(' ')) return;
    let cancelled = false;
    const controller = new AbortController();
    setPhraseLoading(true);
    (async () => {
      try {
        const res = await apiFetch(`${API_BASE}/extract-phrases`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: token.text, lang: baseCode(l2Code) }),
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        const phrases = Array.isArray(data?.phrases)
          ? (data.phrases as unknown[]).filter((phrase): phrase is string => typeof phrase === 'string' && phrase.trim().length > 0)
          : [];
        if (phrases.length === 0 || cancelled) return;
        const results: DictionaryEntry[] = [];
        for (const phrase of phrases) {
          if (cancelled) break;
          const cached = getCachedEntries(baseCode(l2Code), phrase) ?? getCachedEntries(l2Code, phrase);
          if (cached && cached.length > 0) {
            results.push(...cached);
            continue;
          }
          try {
            const found = await fetchEntries(phrase, l2Code, l1Code, controller.signal);
            if (found.length > 0) {
              setCachedEntries(baseCode(l2Code), phrase, found);
              results.push(...found);
            }
          } catch {
            // Skip a phrase that could not be looked up.
          }
        }
        if (cancelled) return;
        const seen = new Set<string>();
        setPhraseCards(results.filter((entry) => {
          if (seen.has(entry.id)) return false;
          seen.add(entry.id);
          return true;
        }));
      } catch (err: any) {
        if (!cancelled && err?.name !== 'AbortError') logwarn('[DICT] phrase extraction failed', err);
      } finally {
        if (!cancelled) setPhraseLoading(false);
      }
    })();
    return () => { cancelled = true; controller.abort(); };
  }, [token.text, token.lemmas.length, l2Code, l1Code]);

  const chatRef = useRef<ChatMessage[]>([]);
  const initialStartedRef = useRef(false);
  useEffect(() => { chatRef.current = chat; }, [chat]);

  // The card instance is reused for a different word: drop the old transcript
  // and re-arm the initial explanation (web AiExplanation behavior).
  useEffect(() => {
    setChat([]);
    chatRef.current = [];
    setChatError(null);
    setChatBusy(false);
    setDraft('');
    initialStartedRef.current = false;
    setShowExplain(false);
  }, [token]);

  const usedPresetKeys = useMemo(
    () => new Set(chat.map((message) => message.presetKey).filter(Boolean) as FollowUpKind[]),
    [chat],
  );
  const lastAssistantId = useMemo(() => {
    for (let i = chat.length - 1; i >= 0; i -= 1) {
      if (chat[i].role === 'assistant') return chat[i].id;
    }
    return null;
  }, [chat]);

  const appendMessage = useCallback((message: ChatMessage) => {
    setChat((current) => [...current, message]);
    chatRef.current = [...chatRef.current, message];
  }, []);

  const patchMessage = useCallback((id: string, patch: Partial<ChatMessage>) => {
    setChat((current) => current.map((message) => (message.id === id ? { ...message, ...patch } : message)));
    chatRef.current = chatRef.current.map((message) => (message.id === id ? { ...message, ...patch } : message));
  }, []);

  const historyFrom = useCallback((messages: ChatMessage[]): ChatTurn[] =>
    messages
      .filter((message) => !message.failed && message.text)
      .map((message) => ({ role: message.role, content: message.prompt || message.text })),
  []);

  const runTurn = useCallback(async (prompt: string, history: ChatTurn[], assistantId: string) => {
    setChatBusy(true);
    setChatError(null);
    try {
      const text = await chatOnce(prompt, history);
      patchMessage(assistantId, { text });
    } catch (err: any) {
      patchMessage(assistantId, { failed: true });
      setChatError(err?.message || t('aiChatReplyFailed'));
    } finally {
      setChatBusy(false);
    }
  }, [patchMessage]);

  const buildInitialPrompt = useCallback(() => {
    const lemma = token.lemmas[0]?.lemma || token.text;
    // SPEC-135 EXT-23: shared assembly, real language name, code ticks.
    return buildWordExplainPrompt({
      templates: {
        contextForm: rawTemplate('explainWordContextForm'),
        context: rawTemplate('explainWordContext'),
        plain: rawTemplate('explainWord'),
        morphology: rawTemplate('explainMorphology'),
        ticks: rawTemplate('explainTicks'),
      },
      l2Name: l2DisplayName,
      word: lemma,
      contextForm: contextText && token.text !== lemma ? token.text : undefined,
      context: contextText,
      l2Code,
    });
  }, [token, l2Code, l2DisplayName, contextText, rawTemplate]);

  const startInitialExplanation = useCallback(() => {
    const prompt = buildInitialPrompt();
    const id = `assistant-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    appendMessage({ id, role: 'assistant', text: '', prompt });
    void runTurn(prompt, [], id);
  }, [appendMessage, buildInitialPrompt, runTurn]);

  // Start the initial explanation once the subscription check resolves and the
  // learner is Pro. The button is visible immediately; free users get the
  // unified Pro banner inside the section (ADR-0034 / SPEC-134 parity).
  useEffect(() => {
    if (!showExplain || subLoading || !isPro) return;
    if (initialStartedRef.current) return;
    initialStartedRef.current = true;
    startInitialExplanation();
  }, [showExplain, subLoading, isPro, startInitialExplanation]);

  const sendMessage = useCallback(async (displayText: string, prompt: string, presetKey?: FollowUpKind) => {
    if (chatBusy) return;
    const history = historyFrom(chatRef.current);
    const stamp = Date.now();
    const suffix = Math.random().toString(36).slice(2, 6);
    appendMessage({ id: `user-${stamp}-${suffix}`, role: 'user', text: displayText, prompt, presetKey });
    appendMessage({ id: `assistant-${stamp}-${suffix}`, role: 'assistant', text: '', prompt });
    await runTurn(prompt, history, `assistant-${stamp}-${suffix}`);
  }, [chatBusy, historyFrom, appendMessage, runTurn]);

  const handleSend = useCallback(() => {
    const text = draft.trim();
    if (!text || chatBusy) return;
    setDraft('');
    void sendMessage(text, text);
  }, [draft, chatBusy, sendMessage]);

  const buildPresetPrompt = useCallback((kind: FollowUpKind): string => {
    const word = token.lemmas[0]?.lemma || token.text;
    const language = l2DisplayName;
    const context = contextText?.replace(/[.。！!？?…]+$/, '');
    const contextForm = token.text !== word ? token.text : undefined;
    let prompt = '';
    if (kind === 'inflection') {
      prompt = context && contextForm
        ? t('followupInflectionContextForm', [language, word, contextForm, context])
        : context
          ? t('followupInflectionContext', [language, word, context])
          : t('followupInflection', [language, word]);
    } else if (kind === 'morphemes') {
      prompt = context
        ? t('followupMorphemesContext', [language, word, context])
        : t('followupMorphemes', [language, word]);
    } else if (kind === 'etymology') {
      prompt = t('followupEtymology', [language, word]);
    } else if (kind === 'syntax') {
      prompt = context
        ? t('followupSyntaxContext', [language, word, context])
        : t('followupSyntax', [language, word]);
    } else {
      prompt = context
        ? t('followupSynonymsContext', [language, word, context])
        : t('followupSynonyms', [language, word]);
      prompt += `\n\n${t('followupSynonymsExamples', [language])}`;
    }
    // Same backtick formatting contract as the main prompt (SPEC-035).
    return `${prompt}\n\n${t('explainTicks', [l2DisplayName])}`;
  }, [token, l2DisplayName, contextText]);

  const handleFollowUp = useCallback(async (kind: FollowUpKind) => {
    if (!isPro || chatBusy) return;
    const label = t(FOLLOW_UPS.find((entry) => entry.kind === kind)?.labelKey ?? kind);
    if (kind === 'examples') {
      try {
        const word = token.lemmas[0]?.lemma || token.text;
        const response = await apiFetch(
          `${API_BASE}/subs-search?terms=${encodeURIComponent(word)}&l2=${encodeURIComponent(baseCode(l2Code))}&limit=5&context=2`,
        );
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const results = await response.json();
        const lines = Array.isArray(results)
          ? results.flatMap((result: any) => String(result.subs_l2 || '').split('\n').slice(0, 2)).filter(Boolean)
          : [];
        if (lines.length === 0) throw new Error(t('noSubtitleExamples'));
        const prompt = `${t('subsAiExamples', [String(results.length), l2DisplayName, word])}\n\n${lines.join('\n')}`;
        await sendMessage(label, prompt, kind);
      } catch (err: any) {
        setChatError(err?.message || t('examplesFailed'));
      }
      return;
    }
    await sendMessage(label, buildPresetPrompt(kind), kind);
  }, [isPro, chatBusy, token, l2Code, l2DisplayName, sendMessage, buildPresetPrompt]);

  /** Copy a reply and flash its icon into a check (web `handleCopy` parity:
   *  same 1.5 s confirmation, same failure log). */
  const handleCopyReply = useCallback((id: string, text: string) => {
    navigator.clipboard.writeText(text).then(() => {
      setCopiedId(id);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedId(null), 1500);
    }).catch((err: unknown) => {
      log('AI reply copy failed', { error: String(err) });
    });
  }, []);

  useEffect(() => () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
  }, []);

  /** Re-run the last assistant reply as the end of the conversation: later
   *  turns are dropped first, then the reply is re-requested with the surviving
   *  history (web regenerate semantics). */
  const handleRegenerate = useCallback(() => {
    if (chatBusy) return;
    const messages = chatRef.current;
    let index = messages.length - 1;
    while (index >= 0 && messages[index].role !== 'assistant') index -= 1;
    if (index < 0) return;
    const target = messages[index];
    const before = messages.slice(0, index);
    const prompt = target.prompt
      || [...before].reverse().find((message) => message.role === 'user')?.prompt
      || target.text;
    if (!prompt) return;
    setChat(before);
    chatRef.current = before;
    const id = `assistant-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    appendMessage({ id, role: 'assistant', text: '', prompt });
    void runTurn(prompt, historyFrom(before), id);
  }, [appendMessage, chatBusy, historyFrom, runTurn]);

  const handleExplain = useCallback(() => {
    setShowExplain((open) => !open);
  }, []);

  const l2Base = baseCode(l2Code);
  const searchUrl = `${WEB_APP}/${encodeURIComponent(l1Code)}/${encodeURIComponent(l2Code)}/dictionary?q=${encodeURIComponent(token.text)}`;

  return (
    <div className="lpv-dict-card" onClick={(e) => e.stopPropagation()}>
      {/* Card header: word + pronunciation + save + close */}
      <div className="lpv-dict-card-header">
        <div className="lpv-dict-card-header-left">
          {onBack && (
            <button type="button" className="lpv-dict-back" onClick={onBack} title={t('back')} aria-label={t('back')}>←</button>
          )}
          <span className="lpv-dict-card-word"><RareGlyphText text={token.text} /></span>
          {token.pronunciation && (
            <span
              className={`lpv-dict-card-pron ${isLatinPhonetic(token.pronunciation) ? 'lpv-ipa' : 'lpv-ipa-tail'}`}
              lang={phoneticLang}
              dir="ltr"
            >
              [{token.pronunciation}]
            </span>
          )}
          {token.lemmas.length > 0 && token.lemmas[0]!.lemma !== token.text && (
            <span className="lpv-dict-card-lemma">
              {t('lemma')}: {token.lemmas.map((l) => l.lemma).join(', ')}
            </span>
          )}
        </div>
        <div className="lpv-dict-card-header-right">
          <button
            type="button"
            className="lpv-dict-card-copy"
            title={t('copy')}
            aria-label={t('copy')}
            onClick={(event) => {
              event.stopPropagation();
              navigator.clipboard.writeText(token.text).catch(() => {});
            }}
          >
            <Copy size={14} />
          </button>
          <button onClick={onClose} className="lpv-dict-card-close" title={t('close')}>
            <X size={14} />
          </button>
        </div>
      </div>

      {/* Card body */}
      <div className="lpv-dict-card-body">
        {/* Follow-link (page hyperlink) sits INSIDE the padded body so it lines
            up with the Explain / Save / Search-images buttons and shares the
            card-body padding + flex gap (web/entry-card parity). */}
        {linkUrl && (
          <button
            type="button"
            className="lpv-page-follow-link"
            onClick={(event) => {
              event.stopPropagation();
              if (onFollowLink) onFollowLink(linkUrl);
              else window.location.assign(linkUrl);
            }}
          >
            {t('followLink')} →
          </button>
        )}

        {/* AI explanation — always show the "Let DeepSeek Explain" button
            immediately (not deferred until the subscription check). Non-Pro
            users get the upgrade prompt inside the explain section after they
            tap it (ADR-0034, web parity). */}
        {!showExplain && (
          <Button
            onClick={handleExplain}
            variant="outline"
            size="sm"
            className="lpv-explain-btn"
            title={t('explainPro')}
          >
            <Sparkles size={14} /> {t('explain')}
          </Button>
        )}

        {/* Context sentence + External Search: two equal-width toggles side by
            side, each expanding its own panel below (web popup parity —
            SPEC-086 §8, SPEC-094). The popup has no image buttons; the entry
            card's source row carries the scoped Bing/Google links. */}
        {(contextText || externalSearchGroups.length > 0) && (
          <div className="lpv-dict-toggles">
            {contextText && (
              <button
                type="button"
                className="lpv-dict-toggle"
                aria-expanded={showContextSentence}
                onClick={(event) => { event.stopPropagation(); setShowContextSentence((open) => !open); }}
              >
                <Quote size={14} />
                <span>{t('contextSentence')}</span>
                {showContextSentence ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              </button>
            )}
            {externalSearchGroups.length > 0 && (
              <button
                type="button"
                className="lpv-dict-toggle"
                aria-expanded={showExternalSearch}
                onClick={(event) => { event.stopPropagation(); setShowExternalSearch((open) => !open); }}
              >
                <Globe size={14} />
                <span>{t('externalSearch')}</span>
                {showExternalSearch ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              </button>
            )}
          </div>
        )}

        {contextText && showContextSentence && (
          <ContextSentenceCard contextText={contextText} l1Code={l1Code} l2Code={l2Code} />
        )}

        {externalSearchGroups.length > 0 && showExternalSearch && (
          <div className="lpv-dict-external-panel">
            {externalSearchGroups.map(({ group, links }) => (
              <div key={group} className="lpv-dict-external-group">
                <div className="lpv-dict-external-group-title">
                  {t(flatI18nKey(EXTERNAL_SEARCH_GROUP_TITLES[group]))}
                </div>
                <div className="lpv-dict-external-links">
                  {links.map((link) => (
                    <a
                      key={link.key}
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="lpv-dict-external-link"
                      title={t(flatI18nKey(link.titleKey))}
                      onClick={(event) => event.stopPropagation()}
                    >
                      <img src={faviconUrl(link.domain)} alt="" width={14} height={14} loading="lazy" />
                      <span>{t(flatI18nKey(link.titleKey))}</span>
                    </a>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* AI Explanation — multi-turn chat (SPEC-135 EXT-22): the initial
            explanation, preset aspects and free-form questions share one
            transcript, with regenerate/copy per reply. Free users get the
            unified Pro banner (ADR-0034 / SPEC-134). */}
        {showExplain && (
          <div className="lpv-explain-section">
            {subLoading && (
              <div className="lpv-explain-loading"><span className="lpv-spinner" /> {t('aiThinking')}</div>
            )}
            {!subLoading && !isPro && (
              <ProBanner
                reason={t('aiProFeature')}
                l1Code={l1Code}
                l2Code={l2Code}
                isLoggedIn={isLoggedIn}
                authLoading={wordsLoading}
                onLogin={onRequireLogin}
              />
            )}
            {isPro && (
              <>
                <div className="lpv-chat-header">
                  <Sparkles size={12} />
                  <span>{t('aiSays')}</span>
                  {chatBusy && <span className="lpv-spinner lpv-spinner-sm" aria-hidden="true" />}
                </div>
                <div className="lpv-chat" role="log" aria-live="polite">
                  {chat.map((message) => (
                    <div
                      key={message.id}
                      className={`lpv-chat-turn lpv-chat-${message.role}${message.failed ? ' is-failed' : ''}`}
                    >
                      {message.text
                        ? <Markdown text={message.text} onCodeClick={message.role === 'assistant' ? onLookupWord : undefined} />
                        : message.failed
                          ? <span className="lpv-chat-failed">{t('aiChatReplyFailed')}</span>
                          : <div className="lpv-explain-loading"><span className="lpv-spinner lpv-spinner-sm" /> {t('gettingAiResponse')}</div>}
                      {message.role === 'assistant' && message.text && (
                        /* Web order: regenerate first, then copy; both are
                           icon-only with an aria-label/title, so the row does
                           not grow with the locale (SPEC-135 AC-38). */
                        <div className="lpv-chat-actions">
                          {message.id === lastAssistantId && (
                            <button
                              type="button"
                              className="lpv-chat-action"
                              aria-label={t('regenerate')}
                              title={t('regenerate')}
                              disabled={chatBusy}
                              onClick={handleRegenerate}
                            >
                              <RefreshCw size={12} />
                            </button>
                          )}
                          <button
                            type="button"
                            className="lpv-chat-action"
                            aria-label={t('copy')}
                            title={t('copy')}
                            disabled={chatBusy}
                            onClick={() => handleCopyReply(message.id, message.text)}
                          >
                            {copiedId === message.id ? <Check size={12} /> : <Copy size={12} />}
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                {chatError && <div className="lpv-explain-error">{chatError}</div>}
                {isPro && (
                  <div className="lpv-explain-followups" aria-label={t('actions')}>
                    {FOLLOW_UPS.filter(({ kind }) => !usedPresetKeys.has(kind)).map(({ kind, labelKey }) => (
                      <button
                        key={kind}
                        type="button"
                        className="lpv-explain-followup"
                        disabled={chatBusy}
                        onClick={() => handleFollowUp(kind)}
                      >
                        {t(labelKey)}
                      </button>
                    ))}
                  </div>
                )}
                <form
                  className="lpv-chat-form"
                  onSubmit={(event) => { event.preventDefault(); handleSend(); }}
                >
                  <input
                    className="lpv-chat-input"
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    placeholder={t('askFollowUp')}
                    aria-label={t('askFollowUp')}
                    disabled={chatBusy}
                  />
                  <button
                    type="submit"
                    className="lpv-chat-send"
                    disabled={chatBusy || !draft.trim()}
                  >
                    {t('send')}
                  </button>
                </form>
              </>
            )}
          </div>
        )}

        {error && (
          <div className="lpv-dict-error">
            {t('dictLoadFailed', [error])}
          </div>
        )}

        {/* Loading → stable entry-card skeletons (web parity), not a spinner */}
        {loading && (
          <>
            <EntryCardSkeleton />
            <EntryCardSkeleton />
          </>
        )}

        {!loading && !phraseLoading && !error && entries.length === 0 && phraseCards.length === 0 && (
          <div className="lpv-dict-empty">
            <span>{t('noDictionaryEntry', [token.text])}</span>
            {token.lemmas.length > 0 && (
              <span> {t('triedLemmas')}: {token.lemmas.map((l) => l.lemma).join(', ')}</span>
            )}
            <div className="lpv-dict-empty-link">
              <a href={searchUrl} target="_blank" rel="noopener noreferrer">
                {t('searchOnLanguagePlayer')}
              </a>
            </div>
          </div>
        )}

        {!loading && !error && entries.length > 0 && (
          <>
            {entries.map((entry, index) => (
              <EntryRow
                key={`${entry.dictionary?.id ?? 'llm'}-${entry.id}`}
                entry={entry}
                l1Code={l1Code}
                l2Code={l2Code}
                tokenForm={token.text}
                contextText={contextText}
                cueStartTime={cueStartTime}
                videoTitle={videoTitle}
                pageUrl={pageUrl}
                pageTitle={pageTitle}
                onRequireLogin={onRequireLogin}
                showReviewPromo={index === 0 && reviewPromoDismissed === false}
                onDismissReviewPromo={dismissReviewPromo}
              />
            ))}
          </>
        )}

        {/* SPEC-135 EXT-25: canonical phrase cards for a multi-word selection. */}
        {phraseLoading && <EntryCardSkeleton />}
        {!phraseLoading && phraseCards.length > 0 && (
          <div className="lpv-dict-phrases">
            <div className="lpv-dict-phrases-title">{t('phrases')}</div>
            {phraseCards.map((entry) => (
              <EntryRow
                key={`phrase-${entry.dictionary?.id ?? 'llm'}-${entry.id}`}
                entry={entry}
                l1Code={l1Code}
                l2Code={l2Code}
                tokenForm={entry.head}
                contextText={contextText}
                cueStartTime={cueStartTime}
                videoTitle={videoTitle}
                pageUrl={pageUrl}
                pageTitle={pageTitle}
                onRequireLogin={onRequireLogin}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default DictionaryCard;
