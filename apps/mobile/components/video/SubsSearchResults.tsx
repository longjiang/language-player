import { ContextHelp } from '@/components/docs/ContextHelp';
import { useTranslationAccess } from '@/hooks/use-translation-access';
import { toggleAllSubsSearchOptions, isSubsSearchOptionChecked, toggleSubsSearchOption, subsSearchAdvancedScope, mergeSubsSearchCategories, uniqueSubsSearchForms, subsSearchFormOptions, subsSearchFormGroupChecked, toggleSubsSearchFormGroup, commitSubsSearchForms, type SubsSearchFormOption, type SubsSearchHanForms, type SubsSearchSelection, type SubsSearchCategoryOption } from '@langplayer/utils';
import { KeyboardHeightSpacer } from '@/components/ui/keyboard-height-spacer';
import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import { View, Text, FlatList, ScrollView, ActivityIndicator, useWindowDimensions } from 'react-native';
import { MenuView } from '@/components/ui/menu-view';
import Toast from 'react-native-toast-message';
import { Pressable } from '@/components/ui/pressable';
import { SearchBar } from '@/components/ui/search-bar';
import { Button, buttonTextClass } from '@/components/ui/button';
import * as Dialog from '@/components/ui/dialog';
import { useLanguage } from '@/contexts/LanguageContext';
import { useSettingsContext } from '@/contexts/SettingsContext';
import { useSubscription } from '@/contexts/SubscriptionContext';
import { useT } from '@/hooks/use-t';
import { log, logwarn } from '@/lib/logger';
import { PYTHON_API_URL } from '@/lib/api-url';
import { useResponsive } from '@/hooks/use-responsive';
import { useVideos } from '@langplayer/api-client';
import {
  parseSubsL2,
  findMatchLine,
  parseNotes,
  durationToSeconds,
  applyFilterAndSort,
  contextChar,
  CONTEXT_GROUP_PLACEHOLDER,
  AI_ANALYZE_LIMIT,
  buildAiPayload,
  buildAiPrompt,
  buildAiOrderedVideos,
  parseAiResponse,
  parseSubtitleCSV,
  subsSearchPanelState,
} from '@langplayer/utils';
import type { AiGroupingResult, SubsSearchSortKey } from '@langplayer/utils';
import type { SubsSearchVideo, SubtitleLine } from '@langplayer/shared';
import { youTubeCategoryLabel } from '@langplayer/shared';

import { useDemandTranslations } from '@/hooks/use-demand-translations';
import { SubsSearchRow } from './SubsSearchRow';
import { SubsSearchPlaybackModal } from './SubsSearchPlaybackModal';
import { ProBanner } from '@/components/pro-banner';
import { isOfflineModeError } from '@/lib/offline-mode';
import { baseCode } from '@langplayer/utils';
import { ICON_MUTED, ICON_PRIMARY } from '@/lib/theme-colors';
import { X, ChevronDown, ChevronRight, MoreHorizontal, ArrowUpDown, SlidersHorizontal } from 'lucide-react-native';

interface SubsSearchResultsProps {
  /** All searchable forms (head + written variants + conjugated forms). */
  allTerms: string[];
  /** Dictionary head form — the "lemma" quick-filter pill. */
  headTerm?: string;
  /** Kana reading of the head form (Japanese only), when it differs. */
  kanaTerm?: string | null;
  /** Conjugated forms + corpus-discovered surface forms (SPEC-109). */
  inflectedTerms?: string[];
  /** Raw written variants, before query optimization. */
  writtenTerms?: string[];
  /** Structured Chinese script identities and corpus-only surface discoveries. */
  hanForms?: SubsSearchHanForms;
  discoveredTerms?: string[];
  /** True while the form list is still being generated. */
  formsLoading?: boolean;
}

/** ADR-0034: free users see the first 5 subs-search hits. */
const FREE_SUBS_SEARCH_HITS = 5;

/** Content filter pills shown in the nav bar next to the forms toggle
 *  (SPEC-079 parity, SPEC-082 Task 6). "Entertainment" relabels the Music
 *  pill but still matches YouTube Music (10) + Entertainment (24); "Other"
 *  is its complement. Both labels reuse existing CSV keys. */
type VideoFilterKey = 'all' | 'tvShows' | 'entertainment' | 'other';

const FILTER_PILLS: { key: VideoFilterKey; labelKey: string }[] = [
  { key: 'all', labelKey: 'filter.all' },
  { key: 'tvShows', labelKey: 'title.tv_shows' },
  { key: 'entertainment', labelKey: 'category.entertainment' },
  { key: 'other', labelKey: 'label.other' },
];

/** Sort options for the results toolbar (SPEC-082 Task 8; AI arrives in Task 10). */
const SORT_OPTIONS: { key: SubsSearchSortKey; labelKey: string }[] = [
  { key: 'views', labelKey: 'sort.most_viewed' },
  { key: 'likes', labelKey: 'title.likes' },
  { key: 'date', labelKey: 'title.date' },
  { key: 'length', labelKey: 'title.length' },
  { key: 'leftContext', labelKey: 'title.leftContext' },
  { key: 'rightContext', labelKey: 'title.rightContext' },
  { key: 'ai', labelKey: 'sort.ai' },
];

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

export function SubsSearchResults({
  allTerms,
  headTerm = '',
  kanaTerm = null,
  inflectedTerms = [],
  writtenTerms,
  hanForms,
  discoveredTerms,
  formsLoading = false,
}: SubsSearchResultsProps) {
  const { l1Lang, l2Lang } = useLanguage();
  const { getL2, search } = useSettingsContext();
  // Translation lines are PER-L2 (`l2[code].display.translation`).
  const { ownerId: translationOwner } = useTranslationAccess();
  const showTranslation = !!translationOwner && getL2(baseCode(l2Lang.code)).display.translation;
  const { isPro } = useSubscription();
  const t = useT();
  const videosApi = useVideos();
  const { height: screenHeight } = useWindowDimensions();
  const { isMd } = useResponsive();
  // Playback modal — the result list is the default surface; clicking a result
  // opens the shared playback modal (SubsSearchPlaybackModal) on that video.
  const [videoOpen, setVideoOpen] = useState(false);

  // Full fetched result pool + the youtube_ids skipped for failed embeds.
  // `videos` below is derived from these so a skipped video can be replaced
  // by the next pool entry without losing its free quota slot.
  const [pool, setPool] = useState<SubsSearchVideo[]>([]);
  const poolLookupRef = useRef('');
  const [requestedLookup, setRequestedLookup] = useState('');
  const [skippedIds, setSkippedIds] = useState<ReadonlySet<string>>(() => new Set());
  const skippedIdsRef = useRef<ReadonlySet<string>>(skippedIds);
  const [totalHits, setTotalHits] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  // Content filter pill (All / TV Shows / Entertainment / Other) — SPEC-082 Task 6.
  const [videoFilter, setVideoFilter] = useState<VideoFilterKey>('all');
  // ── Forms filter (SPEC-109) ──
  // null uses the optimized default; [] means explicitly none. The dialog
  // edits literal form draft terms; only Apply commits its selection.
  const [selectedForms, setSelectedForms] = useState<string[] | null>(null);
  const [formsDialogOpen, setFormsDialogOpen] = useState(false);
  const [expandedFormGroups, setExpandedFormGroups] = useState<SubsSearchFormOption['key'][]>([]);
  const [draftForms, setDraftForms] = useState<string[]>([]);
  // List: text filter + sort (SPEC-082 Task 8).
  const [listSearch, setListSearch] = useState('');
  const [listSort, setListSort] = useState<SubsSearchSortKey>('views');
  /** First visible row in the show-all list — drives lazy translation. */
  const [visibleVideoRows,setVisibleVideoRows]=useState<string[]>([]);
  const viewabilityConfig=useRef({itemVisiblePercentThreshold:10,minimumViewTime:100}).current;
  const onDemandViewable=useRef(({viewableItems}:{viewableItems:import('react-native').ViewToken<ListItem>[]})=>{
    const rows=viewableItems.flatMap(({item})=>item?.kind==='row'?[JSON.stringify([item.video.id,item.video.matchLineIndex])]:[]);
    setVisibleVideoRows(prev=>JSON.stringify(prev)===JSON.stringify(rows)?prev:rows);
  }).current;

  // ── Advanced search (custom terms / exclude terms / shows / categories) ──
  // Null tvShowIds / categoryIds mean unrestricted; [] means none. `customTerms` replaces the
  // auto-derived term string when non-empty (web parity).
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [customTerms, setCustomTerms] = useState('');
  const [excludeTerms, setExcludeTerms] = useState('');
  const [tvShowIds, setTvShowIds] = useState<SubsSearchSelection>(null);
  const [categoryIds, setCategoryIds] = useState<SubsSearchSelection>(null);
  const [shows, setShows] = useState<Array<{ id: number; title: string }>>([]);
  const [showsExpanded, setShowsExpanded] = useState(true);
  const [categoriesExpanded, setCategoriesExpanded] = useState(true);
  const [categoryOptions, setCategoryOptions] = useState<{ owner: string; options: SubsSearchCategoryOption[] }>({ owner: '', options: [] });

  // null follows the dynamic optimized default; explicit terms are not pruned.
  // "All forms" (empty selection) uses `allTerms`, which already includes
  // written variants. A new word starts from All forms.
  const formTerms = useMemo(() => selectedForms ?? uniqueSubsSearchForms(allTerms), [allTerms, selectedForms]);
  useEffect(() => {
    setSelectedForms(null);
    setFormsDialogOpen(false);
  }, [headTerm]);

  // The term string actually searched: custom terms win over the auto-derived
  // form selection. Everything below uses this effective term.
  const searchTerm = customTerms.trim() ? customTerms : formTerms.join(',');
  const searchLanguage = baseCode(l2Lang.code);
  const lookupKey = `${searchLanguage}:${headTerm || allTerms[0] || ''}`;
  const waitingForForms = formsLoading && !customTerms.trim();
  const isAdvancedActive =
    customTerms.trim().length > 0 ||
    excludeTerms.trim().length > 0 ||
    tvShowIds !== null ||
    categoryIds !== null;

  // Load the TV-show checklist for this L2 when the modal first opens.
  const [showsLoaded, setShowsLoaded] = useState(false);
  useEffect(() => {
    if (!advancedOpen || showsLoaded) return;
    setShowsLoaded(true);
    fetch(`${PYTHON_API_URL}/tv-shows?l2=${baseCode(l2Lang.code)}&limit=200`)
      .then((res) => (res.ok ? res.json() : Promise.reject(res.status)))
      .then((data: any) => {
        const list = Array.isArray(data) ? data : [];
        setShows(
          list
            .filter((s: any) => s && typeof s.id === 'number' && s.title)
            .map((s: any) => ({ id: s.id, title: String(s.title) })),
        );
      })
      .catch((err) => logwarn('[LP Mobile] subs-search failed to load tv shows for advanced search:', err));
  }, [advancedOpen, showsLoaded, l2Lang.code]);

  // Split comma-separated terms for highlighting
  const highlightTerms = useMemo(
    () => searchTerm.split(',').map((t) => t.trim()).filter(Boolean),
    [searchTerm],
  );

  // Content filter: narrows the fetched pool by category / TV-show membership.
  // Client-side over the already-fetched results, like the exact-match toggle
  // (the server has no NOT-IN filter, so "Other" can't be expressed there).
  const applyVideoFilter = useCallback(
    (list: SubsSearchVideo[]): SubsSearchVideo[] => {
      switch (videoFilter) {
        case 'entertainment':
          return list.filter((v) => v.category === 10 || v.category === 24);
        case 'other':
          return list.filter((v) => v.category !== 10 && v.category !== 24);
        case 'tvShows':
          return list.filter((v) => !!v.tv_show);
        case 'all':
        default:
          return list;
      }
    },
    [videoFilter],
  );

  // Visible results: drop videos whose embeds failed, apply the content
  // filter pill, then apply the free quota (first 5) to the *playable* list so
  // skipped videos don't consume a free member's slot.
  const videos = useMemo(() => {
    const playable = pool.filter((v) => !skippedIds.has(v.youtube_id));
    const filtered = applyVideoFilter(playable);
    return isPro ? filtered : filtered.slice(0, FREE_SUBS_SEARCH_HITS);
  }, [pool, skippedIds, isPro, applyVideoFilter]);

  // ── Result list / player queue: filter + sort ──
  // This same ordering drives both the rendered list and the player's prev/next
  // queue, so moving through the player follows the displayed order (web parity).

  // ── AI grouping ("Sort by AI", SPEC-082 Task 10) ──
  // The LLM analyzes the first AI_ANALYZE_LIMIT most-popular results and
  // assigns each video id to a meaning/pattern group. `aiKey` records which
  // cache key the current `aiGroups` corresponds to, so a stale result (new
  // term / new videos) is never applied. Results are cached per key to avoid
  // re-requesting when the user toggles away from AI sort and back.
  const [aiGroups, setAiGroups] = useState<AiGroupingResult | null>(null);
  const [aiKey, setAiKey] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState(false);
  const aiCacheRef = useRef<Map<string, AiGroupingResult>>(new Map());
  const [aiRetryTick, setAiRetryTick] = useState(0);

  const aiAnalyzed = useMemo(
    () => (listSort === 'ai' ? pool.slice(0, AI_ANALYZE_LIMIT) : []),
    [listSort, pool],
  );
  const aiCacheKey = useMemo(
    () =>
      aiAnalyzed.length > 0
        ? `${l2Lang.code}|${searchTerm}|${aiAnalyzed.map((v) => v.id).join(',')}`
        : '',
    [aiAnalyzed, searchTerm, l2Lang.code],
  );
  const aiGroupsValid = listSort === 'ai' && aiKey === aiCacheKey && aiGroups !== null;

  useEffect(() => {
    if (listSort !== 'ai' || aiAnalyzed.length === 0) return;
    const key = aiCacheKey;
    const cached = aiCacheRef.current.get(key);
    if (cached) {
      setAiGroups(cached);
      setAiKey(key);
      setAiLoading(false);
      setAiError(false);
      return;
    }

    let cancelled = false;
    setAiLoading(true);
    setAiError(false);

    const l1Name = l1Lang.name;
    const l2Name = l2Lang.name;
    const lines = buildAiPayload(aiAnalyzed);
    const prose = t('prompt.subs_ai_group', { n: aiAnalyzed.length, l2Name, term: searchTerm });
    const prompt = buildAiPrompt({ prose, lines, l1Name, l2Name, term: searchTerm });
    log('[subsSearch] AI grouping request', {
      term: searchTerm,
      n: aiAnalyzed.length,
      promptChars: prompt.length,
    });

    fetch(`${PYTHON_API_URL}/chatgpt`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt, cache: true }),
    })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data: any) => {
        if (cancelled) return;
        if (data?.status !== 'success' || typeof data.response !== 'string') {
          throw new Error('bad /chatgpt response');
        }
        const parsed = parseAiResponse(data.response);
        if (!parsed) throw new Error('unparseable AI grouping response');
        aiCacheRef.current.set(key, parsed);
        setAiGroups(parsed);
        setAiKey(key);
        setAiLoading(false);
        setAiError(false);
        log('[subsSearch] AI grouping applied', {
          patterns: parsed.patterns.length,
          otherIds: parsed.otherIds.length,
        });
      })
      .catch((err) => {
        if (!cancelled) {
          logwarn('[subsSearch] AI grouping failed', {
            message: err?.message ?? String(err),
          });
          setAiError(true);
          setAiLoading(false);
        }
      });

    return () => { cancelled = true; };
  }, [listSort, aiAnalyzed, aiCacheKey, l1Lang.code, l2Lang.code, searchTerm, t, aiRetryTick]);

  // Ordered display list for AI sort: pattern groups (LLM order), then
  // Other Patterns (analyzed ids the LLM didn't assign to any pattern —
  // including unmentioned leftovers), then everything beyond the analyzed 50
  // in original order. Based on the raw `pool` so the ordering is stable.
  const aiOrderedVideos = useMemo(
    () => (aiGroupsValid ? buildAiOrderedVideos(aiGroups!, aiAnalyzed, pool) : null),
    [aiGroupsValid, aiGroups, aiAnalyzed, pool],
  );

  const filteredVideos = useMemo(() => {
    if (listSort !== 'ai' || !aiOrderedVideos) {
      return applyFilterAndSort(videos, listSearch, listSort, searchTerm);
    }
    // Video-type pill + free-user quota filter the already-grouped AI order
    // (no re-analysis), then the text filter narrows within groups.
    let result = applyVideoFilter(aiOrderedVideos);
    if (!isPro) result = result.slice(0, FREE_SUBS_SEARCH_HITS);
    const q = listSearch.trim().toLowerCase();
    return q
      ? result.filter(
          (v) =>
            v.title.toLowerCase().includes(q) ||
            v.subs_l2.some((l) => l.line.toLowerCase().includes(q)),
        )
      : result;
  }, [listSort, aiOrderedVideos, videos, listSearch, searchTerm, applyVideoFilter, isPro]);

  // Group key per video for AI sort: `ai-<i>` per pattern group,
  // `other-patterns` for analyzed-but-unclassified (including ids the LLM
  // never mentioned), `other` for beyond-50.
  const aiGroupKeyFor = useCallback(
    (v: SubsSearchVideo): string | undefined => {
      if (!aiGroupsValid) return undefined;
      for (let i = 0; i < aiGroups!.patterns.length; i++) {
        if (aiGroups!.patterns[i]!.videoIds.includes(v.id)) return `ai-${i}`;
      }
      if (aiAnalyzed.some((a) => a.id === v.id)) return 'other-patterns';
      return 'other';
    },
    [aiGroupsValid, aiGroups, aiAnalyzed],
  );

  // Header content per AI group key: L1 heading + L2 pattern (the LLM writes
  // the heading in L1 and the pattern in L2, per the prompt).
  const aiHeaderInfo = useMemo(() => {
    if (!aiGroupsValid) return undefined;
    const map = new Map<string, { heading: string; pattern?: string }>();
    aiGroups!.patterns.forEach((g, i) => {
      map.set(`ai-${i}`, { heading: g.heading, pattern: g.pattern });
    });
    map.set('other-patterns', { heading: t('label.other_patterns') });
    map.set('other', { heading: t('label.other') });
    return map;
  }, [aiGroupsValid, aiGroups, t]);

  const handleRetryAi = useCallback(() => {
    if (aiCacheKey) aiCacheRef.current.delete(aiCacheKey);
    setAiKey('');
    setAiGroups(null);
    setAiRetryTick((n) => n + 1);
  }, [aiCacheKey]);

  // ── Grouping (SPEC-082 Task 9) ──
  // Left/right-context sorts group rows by the boundary character; the shared
  // sort orders groups largest-first with stable within-group order, so
  // consecutive runs of the same key are the groups.
  const contextGroupKey = useMemo(() => {
    if (listSort !== 'leftContext' && listSort !== 'rightContext') return undefined;
    const side = listSort === 'leftContext' ? 'left' : 'right';
    return (v: SubsSearchVideo) => contextChar(v, searchTerm, side) || CONTEXT_GROUP_PLACEHOLDER;
  }, [listSort, searchTerm]);
  const activeGroupKey = listSort === 'ai' ? aiGroupKeyFor : contextGroupKey;

  // Collapsed groups (rows hidden, header stays). Grouped sorts
  // (left/right-context, AI) start fully collapsed by default — the user
  // expands the headers they care about. Reset logic lives below (after the
  // group keys are computable).
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set());

  const toggleGroup = useCallback((key: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  // Every distinct group key present in the filtered list, so "Collapse All" /
  // "Expand All" can flip them in one go. Only defined when grouping applies.
  const allGroupKeys = useMemo(() => {
    if (!activeGroupKey) return undefined;
    const keys: string[] = [];
    for (const v of filteredVideos) {
      const key = activeGroupKey(v);
      if (key && !keys.includes(key)) keys.push(key);
    }
    return keys;
  }, [activeGroupKey, filteredVideos]);

  // Latest values via refs so the collapse-by-default effect can read them
  // without re-running on every filter keystroke (which would re-collapse
  // groups the user already expanded).
  const activeGroupKeyRef = useRef(activeGroupKey);
  activeGroupKeyRef.current = activeGroupKey;
  const filteredVideosRef = useRef(filteredVideos);
  filteredVideosRef.current = filteredVideos;

  // Grouped sorts start fully collapsed by default. Runs when the sort
  // changes, and again when AI groups first arrive (until then aiGroupKeyFor
  // has no keys to collapse).
  useEffect(() => {
    if (listSort !== 'leftContext' && listSort !== 'rightContext' && listSort !== 'ai') {
      setCollapsedGroups(new Set());
      return;
    }
    const keyFn = activeGroupKeyRef.current;
    if (!keyFn) return;
    const keys = new Set<string>();
    for (const v of filteredVideosRef.current) {
      const k = keyFn(v);
      if (k) keys.add(k);
    }
    setCollapsedGroups(keys);
  }, [listSort, aiGroupsValid]);

  const collapseAll = useCallback(() => {
    if (allGroupKeys) setCollapsedGroups(new Set(allGroupKeys));
  }, [allGroupKeys]);

  const expandAll = useCallback(() => {
    setCollapsedGroups(new Set());
  }, []);

  // Flat display items for the list: plain rows, or header+rows per group when
  // a grouping sort is active. Collapsed groups keep their header.
  type ListItem =
    | { kind: 'header'; key: string; count: number; isFirst: boolean }
    | { kind: 'row'; videoIndex: number; video: SubsSearchVideo };
  const listItems = useMemo<ListItem[]>(() => {
    if (!activeGroupKey) {
      return filteredVideos.map((v, i) => ({ kind: 'row', videoIndex: i, video: v }));
    }
    const groupIndexOf = new Map<string, number>();
    for (const v of filteredVideos) {
      const key = activeGroupKey(v);
      if (key && !groupIndexOf.has(key)) groupIndexOf.set(key, groupIndexOf.size);
    }
    const countOf = new Map<string, number>();
    for (const v of filteredVideos) {
      const key = activeGroupKey(v);
      if (key) countOf.set(key, (countOf.get(key) ?? 0) + 1);
    }
    const items: ListItem[] = [];
    const emitted = new Set<string>();
    filteredVideos.forEach((v, i) => {
      const key = activeGroupKey(v);
      if (!key || emitted.has(key)) return;
      emitted.add(key);
      const isFirst = groupIndexOf.get(key) === 0;
      items.push({ kind: 'header', key, count: countOf.get(key) ?? 0, isFirst });
      if (collapsedGroups.has(key)) return;
      for (let j = i; j < filteredVideos.length && activeGroupKey(filteredVideos[j]!) === key; j++) {
        items.push({ kind: 'row', videoIndex: j, video: filteredVideos[j]! });
      }
    });
    return items;
  }, [filteredVideos, activeGroupKey, collapsedGroups]);

  const currentVideo = filteredVideos[currentIndex] ?? null;

  const applyVideos = useCallback((all: SubsSearchVideo[], owner: string) => {
    poolLookupRef.current = owner;
    setCategoryOptions(previous => ({ owner, options: mergeSubsSearchCategories(previous.owner === owner ? previous.options : [], all) }));
    setTotalHits(all.length);
    // A new search starts with a clean skip list.
    const freshSkips = new Set<string>();
    skippedIdsRef.current = freshSkips;
    setSkippedIds(freshSkips);
    setPool(all);
  }, []);

  // Per-row segments — the matched line only (no prev/next context), matching
  // web; translations are requested per segment (SPEC-082 Task 7). Built over
  // `filteredVideos` so translations index 1:1 with the displayed list.
  const rowSegments = useMemo(
    () =>
      filteredVideos.map((video) => {
        const ml = video.subs_l2[video.matchLineIndex];
        const segs: { text: string; hasTerm: boolean }[] = [];
        const match = ml?.line ?? '';
        if (match) segs.push({ text: match, hasTerm: lineHasAnyTerm(match, highlightTerms) });
        return segs;
      }),
    [filteredVideos, highlightTerms],
  );

  const translationInput = useMemo(() => {
    const lines: SubtitleLine[] = [];
    const forms: (string | null | undefined)[] = [];
    const rowStarts: number[] = [];
    for (const segs of rowSegments) {
      rowStarts.push(lines.length);
      for (const seg of segs) {
        lines.push({ line: seg.text, starttime: 0 });
        forms.push(seg.hasTerm ? firstMatchingForm(seg.text, highlightTerms) : undefined);
      }
    }
    return { lines, forms, rowStarts };
  }, [rowSegments, highlightTerms]);

  const translationKeys=filteredVideos.flatMap((video,i)=>rowSegments[i]!.map((_,j)=>JSON.stringify([video.id,video.matchLineIndex,j])));
  const visibleKeys=visibleVideoRows.flatMap(row=>translationKeys.filter(key=>key.startsWith(row.slice(0,-1)+',')));
  const {translations: translatedListText}=useDemandTranslations(
    translationInput.lines.map(line=>line.line),l1Lang.code,baseCode(l2Lang.code),translationInput.forms,
    translationKeys,visibleKeys,'subtitle-search',showTranslation&&!videoOpen&&!formsDialogOpen&&!advancedOpen,
  );
  const listTranslations=translatedListText.map((line,i)=>line?{line,starttime:translationInput.lines[i]!.starttime}:undefined) as SubtitleLine[];


  // ── Full-subtitles loading ("Load Full Subtitles", web parity) ──
  // The subs-search pool only carries a limited subtitle range around each
  // match. When the playhead leaves that range we pause and offer to load the
  // full transcript. Full subtitles are cached per youtube_id; loading them
  // only swaps the line data — the YouTube player never remounts and the
  // playhead stays exactly where it is.
  const [fullSubsMap, setFullSubsMap] = useState<Record<string, SubtitleLine[]>>({});
  const [loadingFullSubs, setLoadingFullSubs] = useState(false);

  // Fetch the complete transcript for the current video (same source as the
  // watch page). The player element depends only on youtube_id, so this never
  // reloads it; we don't seek, so the playhead stays unchanged.
  const handleLoadFullSubtitles = useCallback(async () => {
    if (!currentVideo || loadingFullSubs) return;
    const youtubeId = currentVideo.youtube_id;
    if (fullSubsMap[youtubeId]?.length) return;
    setLoadingFullSubs(true);
    try {
      const l2Code = baseCode(l2Lang.code);
      const res = await fetch(
        `${PYTHON_API_URL}/videos?youtube_id=${encodeURIComponent(youtubeId)}&subs_l2=1&l2=${l2Code}`,
        { signal: AbortSignal.timeout(15000) },
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data: any = await res.json();
      const rawVideo = data?.video ?? data;
      let lines: SubtitleLine[] = [];
      if (rawVideo?.subs_l2 && typeof rawVideo.subs_l2 === 'string' && rawVideo.subs_l2.length > 100) {
        lines = parseSubtitleCSV(rawVideo.subs_l2);
      } else if (data.lines && Array.isArray(data.lines)) {
        lines = data.lines.map((l: any) => ({
          line: l.line ?? l.text ?? '',
          starttime: l.starttime ?? l.start ?? 0,
        }));
      }
      // Imported video without saved subs — fetch captions through the
      // captions endpoint (watch-page fallback).
      if (lines.length === 0) {
        const captionsRes = await fetch(
          `${PYTHON_API_URL}/get_best_l2_subs?v=${encodeURIComponent(youtubeId)}&l2=${l2Code}`,
          { signal: AbortSignal.timeout(15000) },
        );
        if (captionsRes.ok) {
          const captions: any[] | null = await captionsRes.json();
          if (Array.isArray(captions)) {
            lines = captions.map((c: any) => ({
              line: c.text ?? '',
              starttime: c.start ?? 0,
            }));
          }
        }
      }
      lines = lines.filter((l) => l.line.trim().length > 0);
      if (lines.length === 0) throw new Error('empty subtitles');
      setFullSubsMap((prev) => ({ ...prev, [youtubeId]: lines }));
      Toast.show({ type: 'success', text1: t('msg.full_subtitles_loaded') });
      log('[subsSearch] full subtitles loaded', { youtubeId, lines: lines.length });
    } catch (err) {
      logwarn('[subsSearch] full subtitles load failed', {
        youtubeId,
        message: err instanceof Error ? err.message : String(err),
      });
      Toast.show({ type: 'error', text1: t('msg.full_subtitles_failed') });
    } finally {
      setLoadingFullSubs(false);
    }
  }, [currentVideo, fullSubsMap, loadingFullSubs, l2Lang.code, t]);

  // ── Fetch ──
  // Cache of the most recent fetch (its term string + parsed results), so a
  // narrower form selection can be filtered locally instead of re-querying.
  const cachedVideosRef = useRef<SubsSearchVideo[]>([]);
  const cachedTermRef = useRef('');
  const cachedScopeRef = useRef('');

  useEffect(() => {
    if (waitingForForms) return;
    if (!searchTerm) {
      applyVideos([], lookupKey);
      setRequestedLookup(lookupKey);
      setLoading(false);
      setError(null);
      setVideoOpen(false);
      return;
    }
    let cancelled = false;
    setRequestedLookup(lookupKey);
    setLoading(true);
    setError(null);

    const searchForms = searchTerm.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean);

    const limit = search.expandSubsSearch && isPro ? 500 : 50;
    const { empty, categoryQuery, tvShowQuery, scope } = subsSearchAdvancedScope(lookupKey, categoryIds, tvShowIds, excludeTerms, limit, customTerms.trim() ? null : selectedForms);
    if (empty) {
      applyVideos([], lookupKey);
      setCurrentIndex(0);
      setVideoOpen(false);
      setLoading(false);
      return;
    }

    // Subset switch: every selected form already appeared in the cached fetch,
    // so those results contain all candidate videos — filter them locally.
    const cachedForms = cachedTermRef.current
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
    const isSubset =
      cachedScopeRef.current === scope &&
      searchForms.length > 0 &&
      cachedForms.length > 0 &&
      searchForms.every((f) => cachedForms.includes(f));
    log('[subsSearch] forms filter', {
      term: searchTerm,
      terms: searchForms.length,
      cachedSubset: isSubset,
    });
    if (isSubset && cachedVideosRef.current.length > 0) {
      const filtered = cachedVideosRef.current
        .filter((v) =>
          v.subs_l2.some((l) => searchForms.some((f) => l.line.toLowerCase().includes(f))),
        )
        .map((v) => ({ ...v, matchLineIndex: findMatchLine(v.subs_l2, searchTerm) }));
      if (filtered.length > 0) {
        applyVideos(filtered, lookupKey);
        setCurrentIndex(0);
        setLoading(false);
        return;
      }
    }

    // Advanced filters: category / tv_show narrow server-side; exclude terms
    // drop matching videos client-side after the fetch.
    const excludeList = excludeTerms
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);

    videosApi.searchSubs({
      terms: searchTerm,
      l2: searchLanguage,
      limit,
      context: 3,
      ...(categoryQuery ? { category: categoryQuery } : {}),
      ...(tvShowQuery ? { tv_show: tvShowQuery } : {}),
    })
      .then((data) => {
        if (cancelled) return;
        if (!Array.isArray(data)) throw new TypeError('Unexpected subtitle search response');
        const parsed: SubsSearchVideo[] = data
          .map((v: any) => {
            const lines = parseSubsL2(v.subs_l2 ?? '');
            return {
              id: v.id,
              title: v.title ?? t('label.untitled_video'),
              youtube_id: v.youtube_id,
              subs_l2: lines,
              views: v.views,
              duration: durationToSeconds(v.duration),
              date: v.date,
              category: v.category != null ? Number(v.category) : null,
              tv_show: v.tv_show != null ? Number(v.tv_show) : null,
              notes: parseNotes(v.notes),
              matchLineIndex: findMatchLine(lines, searchTerm),
            };
          })
          .filter((v) =>
            v.subs_l2.some((l) =>
              searchForms.some((f) => l.line.toLowerCase().includes(f)),
            ),
          )
          // Exclude terms: drop any video whose matched line contains one.
          .filter((v) => {
            if (excludeList.length === 0) return true;
            const match = v.subs_l2[v.matchLineIndex];
            if (!match) return true;
            const lower = match.line.toLowerCase();
            return !excludeList.some((x) => lower.includes(x));
          });
          // Diagnostic: confirm the parsed subs_l2 + matchLineIndex feeding the
          // player (matches the playback-modal log for the sync-bug trace).
          log('[subsSearch] fetched', {
            term: searchTerm,
            matched: parsed.length,
            sample: parsed[0]
              ? {
                  youtube_id: parsed[0].youtube_id,
                  matchLineIndex: parsed[0].matchLineIndex,
                  subsLen: parsed[0].subs_l2.length,
                }
              : null,
          });
        applyVideos(parsed, lookupKey);
        cachedVideosRef.current = parsed;
        cachedTermRef.current = searchTerm;
        cachedScopeRef.current = scope;
        setCurrentIndex(0);
        setLoading(false);
      })
      .catch((err) => {
        if (!cancelled) {
          const offline = isOfflineModeError(err);
          const status = typeof err?.code === 'string' && /^[0-9]{3}$/.test(err.code) ? err.code : undefined;
          log('[LP Mobile] [subsSearch] request failed', {
            status,
            kind: offline ? 'offline' : status ? 'http' : /timeout/i.test(String(err?.message)) ? 'timeout' : 'network-or-response',
            forms: searchForms.length,
          });
          setError(t(offline ? 'error.offline_mode_blocked' : 'error.subs_search_failed'));
          setLoading(false);
        }
      });

    return () => { cancelled = true; };
  }, [searchTerm, waitingForForms, lookupKey, searchLanguage, search.expandSubsSearch, isPro, categoryIds, tvShowIds, excludeTerms, applyVideos, selectedForms, customTerms]);

  // Changing the sort or the text filter reorders/shrinks the queue, so the
  // current index may now point at a different (or missing) video. Reset to
  // the top of the newly-ordered list (web parity).
  useEffect(() => {
    setCurrentIndex(0);
  }, [listSort, listSearch]);

  // ── Player callbacks ──

  // Auto-skip videos whose embeds fail (private, embed-disabled, removed…).
  // Each youtube_id is skipped at most once per search (skippedIdsRef guard),
  // so a run of broken results simply advances through the pool once and then
  // shows the empty state — no skipping loop.
  const handleVideoError = useCallback(
    (_error: Error, info?: { messageKey: string; skippable: boolean }) => {
      if (!info?.skippable || !currentVideo) return;
      const erroredId = currentVideo.youtube_id;
      if (skippedIdsRef.current.has(erroredId)) return;

      const nextSkipped = new Set(skippedIdsRef.current);
      nextSkipped.add(erroredId);
      skippedIdsRef.current = nextSkipped;

      const erroredIndex = filteredVideos.findIndex((v) => v.youtube_id === erroredId);
      const playable = pool.filter((v) => !nextSkipped.has(v.youtube_id));
      const contentFiltered = applyVideoFilter(playable);
      // Recompute the full pipeline (content filter → quota → filter/sort) that
      // `filteredVideos` produces after this skip, so the queue stays in the
      // displayed order and the index clamp is exact (web parity).
      const nextVideos = applyFilterAndSort(
        isPro ? contentFiltered : contentFiltered.slice(0, FREE_SUBS_SEARCH_HITS),
        listSearch,
        listSort,
        searchTerm,
      );
      let nextIndex = currentIndex;
      if (erroredIndex !== -1 && currentIndex > erroredIndex) nextIndex = currentIndex - 1;
      if (nextIndex >= nextVideos.length) nextIndex = Math.max(0, nextVideos.length - 1);

      setSkippedIds(nextSkipped);
      // The video after the errored one slides into its slot, so keep the
      // same index; only clamp when the errored video was the last one.
      setCurrentIndex(nextIndex);

      log('[subsSearch] skipped unavailable video', {
        youtubeId: erroredId,
        erroredIndex,
        currentIndex,
        nextIndex,
        nextYoutubeId: nextVideos[nextIndex]?.youtube_id ?? null,
        videosLength: filteredVideos.length,
        poolLength: pool.length,
        remaining: nextVideos.length,
        isPro,
      });
    },
    [currentVideo, filteredVideos, pool, isPro, currentIndex, applyVideoFilter, listSearch, listSort, searchTerm],
  );

  const selectFromList = (idx: number) => {
    setCurrentIndex(idx);
    // Open the playback modal — the list stays mounted underneath (SPEC-082
    // Task 13 list-first layout).
    setVideoOpen(true);
  };

  // ── Toolbar — text filter + sort dropdown (SPEC-082 Tasks 8/10),
  // shown above the list on the default surface. Sort is a native
  // UIMenu/PopupMenu next to the search field, matching web's layout
  // (search input flex-1 + sort Select in one row).
  const currentSortLabel = t(SORT_OPTIONS.find((o) => o.key === listSort)?.labelKey ?? SORT_OPTIONS[0]!.labelKey);
  const toolbar = (
    <View className="mb-2 gap-2">
      <View className="flex-row items-center gap-2">
        <SearchBar
          value={listSearch}
          onChangeText={setListSearch}
          placeholder={t('placeholder.filter_videos', { n: filteredVideos.length })}
          className="flex-1"
        />
        <MenuView
          onPressAction={({ nativeEvent }) => setListSort(nativeEvent.event as SubsSearchSortKey)}
          actions={SORT_OPTIONS.map((opt) => ({
            id: opt.key,
            title: t(opt.labelKey),
            state: (listSort === opt.key ? 'on' : 'off') as 'on' | 'off',
          }))}
        >
          <Pressable className="h-8 flex-row items-center gap-1.5 rounded-md bg-muted/50 px-2.5">
            <ArrowUpDown size={14} color={ICON_MUTED} />
            <Text className="text-xs text-foreground" numberOfLines={1}>
              {currentSortLabel}
            </Text>
            <ChevronDown size={12} color={ICON_MUTED} />
          </Pressable>
        </MenuView>
      </View>
      {/* AI status row — spinner while analyzing, retry on failure
          (web belowToolbar parity). */}
      {listSort === 'ai' && aiLoading ? (
        <View className="flex-row items-center gap-2 px-1">
          <ActivityIndicator size="small" color={ICON_MUTED} />
          <Text className="text-xs text-muted-foreground">{t('msg.ai_analyzing')}</Text>
        </View>
      ) : listSort === 'ai' && aiError ? (
        <View className="flex-row items-center gap-2 px-1">
          <Text className="text-xs text-muted-foreground">{t('msg.ai_grouping_failed')}</Text>
          <Button
            variant="link"
            size="sm"
            onPress={handleRetryAi}
            hitSlop={6}
            accessibilityRole="button"
          >
            <Text className="text-xs font-medium text-primary">{t('action.retry')}</Text>
          </Button>
        </View>
      ) : null}
    </View>
  );


  // ── Advanced search modal content ──
  // Distinct categories present in the current result pool — the checklist
  // source for "categories to include" (known categories get real names).
  const poolCategories = categoryOptions.owner === lookupKey ? categoryOptions.options : [];

  const categoryLabel = (id: number) =>
    youTubeCategoryLabel(id, t, (n) => t('label.category_n', { n }));

  const toggleShow = (id: number) =>
    setTvShowIds((prev) => toggleSubsSearchOption(prev, id, shows.map(show => show.id)));
  const toggleCategory = (id: number) =>
    setCategoryIds((prev) => toggleSubsSearchOption(prev, id, poolCategories.map(category => category.id)));

  const resetAdvanced = () => {
    setCustomTerms('');
    setExcludeTerms('');
    setTvShowIds(null);
    setCategoryIds(null);
  };

  const advancedModalContent = (
    <>
      {/* Header */}
      <View className="flex-row items-center justify-between border-b border-border px-4 py-3">
        <View className="flex-1 flex-row items-center gap-2">
          <SlidersHorizontal size={16} color={ICON_PRIMARY} />
          <Text className="shrink text-base font-bold text-foreground">{t('action.advanced_search')}</Text>
        </View>
        <ContextHelp article="media/subs-search" />
        <Dialog.Close className="rounded-full bg-muted p-2">
          <X size={16} color={ICON_MUTED} />
        </Dialog.Close>
      </View>

      <ScrollView className="max-h-[70vh] shrink p-4" keyboardShouldPersistTaps="handled">
        {/* Custom search terms */}
        <Text className="mb-1 text-xs font-medium text-muted-foreground">{t('label.search_terms')}</Text>
        <SearchBar
          value={customTerms}
          onChangeText={setCustomTerms}
          placeholder={t('placeholder.custom_search_terms')}
          className="mb-4"
        />

        {/* Exclude terms */}
        <Text className="mb-1 text-xs font-medium text-muted-foreground">{t('label.exclude_terms')}</Text>
        <SearchBar
          value={excludeTerms}
          onChangeText={setExcludeTerms}
          placeholder={t('placeholder.exclude_terms')}
          className="mb-4"
        />

        {/* Shows to include */}
        <View className="mb-3 overflow-hidden rounded-lg border border-border">
          <View className="flex-row items-center gap-1 px-3 py-1">
            <Pressable
              onPress={() => setShowsExpanded((v) => !v)}
              accessibilityLabel={t('label.shows_to_include')}
              accessibilityState={{ expanded: showsExpanded }}
              className="min-w-0 flex-1 flex-row items-center gap-2 py-2"
              accessibilityRole="button"
            >
              {showsExpanded ? (
                <ChevronDown size={14} color={ICON_MUTED} />
              ) : (
                <ChevronRight size={14} color={ICON_MUTED} />
              )}
              <Text className="min-w-0 flex-1 text-sm font-medium text-foreground">{t('label.shows_to_include')}</Text>
            </Pressable>
            <Pressable
              onPress={() => setTvShowIds(toggleAllSubsSearchOptions)}
              className="min-h-11 shrink-0 items-center justify-center rounded px-3 active:bg-muted"
              accessibilityRole="button"
              accessibilityLabel={`${t(tvShowIds === null ? 'action.deselect_all' : 'action.select_all')} · ${t('label.all_shows')}`}
            >
              <Text className="text-sm font-medium text-primary">{t(tvShowIds === null ? 'action.deselect_all' : 'action.select_all')}</Text>
            </Pressable>
          </View>
          {showsExpanded && (
            <View className="max-h-52 border-t border-border p-2">
              {shows.length === 0 ? (
                <Text className="px-2 py-2 text-xs text-muted-foreground">{t('msg.no_results')}</Text>
              ) : (
                shows.map((show) => (
                  <Pressable
                    key={show.id}
                    onPress={() => toggleShow(show.id)}
                    className="flex-row items-center gap-2 rounded px-2 py-1.5 active:bg-muted"
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: isSubsSearchOptionChecked(tvShowIds, show.id) }}
                  >
                    <View className={`h-4 w-4 items-center justify-center rounded border ${isSubsSearchOptionChecked(tvShowIds, show.id) ? 'border-primary bg-primary' : 'border-border'}`}>
                      {isSubsSearchOptionChecked(tvShowIds, show.id) && <Text className="text-[10px] font-bold text-primary-foreground">✓</Text>}
                    </View>
                    <Text className="min-w-0 flex-1 text-sm text-foreground">{show.title}</Text>
                  </Pressable>
                ))
              )}
            </View>
          )}
        </View>

        {/* Categories to include */}
        <View className="mb-3 overflow-hidden rounded-lg border border-border">
          <View className="flex-row items-center gap-1 px-3 py-1">
            <Pressable
              onPress={() => setCategoriesExpanded((v) => !v)}
              accessibilityLabel={t('label.categories_to_include')}
              accessibilityState={{ expanded: categoriesExpanded }}
              className="min-w-0 flex-1 flex-row items-center gap-2 py-2"
              accessibilityRole="button"
            >
              {categoriesExpanded ? (
                <ChevronDown size={14} color={ICON_MUTED} />
              ) : (
                <ChevronRight size={14} color={ICON_MUTED} />
              )}
              <Text className="min-w-0 flex-1 text-sm font-medium text-foreground">{t('label.categories_to_include')}</Text>
            </Pressable>
            <Pressable
              onPress={() => setCategoryIds(toggleAllSubsSearchOptions)}
              className="min-h-11 shrink-0 items-center justify-center rounded px-3 active:bg-muted"
              accessibilityRole="button"
              accessibilityLabel={`${t(categoryIds === null ? 'action.deselect_all' : 'action.select_all')} · ${t('label.all_categories')}`}
            >
              <Text className="text-sm font-medium text-primary">{t(categoryIds === null ? 'action.deselect_all' : 'action.select_all')}</Text>
            </Pressable>
          </View>
          {categoriesExpanded && (
            <View className="max-h-52 border-t border-border p-2">
              {poolCategories.length === 0 ? (
                <Text className="px-2 py-2 text-xs text-muted-foreground">{t('msg.no_results')}</Text>
              ) : (
                poolCategories.map(({ id, count }) => (
                  <Pressable
                    key={id}
                    onPress={() => toggleCategory(id)}
                    className="flex-row items-center gap-2 rounded px-2 py-1.5 active:bg-muted"
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: isSubsSearchOptionChecked(categoryIds, id) }}
                  >
                    <View className={`h-4 w-4 items-center justify-center rounded border ${isSubsSearchOptionChecked(categoryIds, id) ? 'border-primary bg-primary' : 'border-border'}`}>
                      {isSubsSearchOptionChecked(categoryIds, id) && <Text className="text-[10px] font-bold text-primary-foreground">✓</Text>}
                    </View>
                    <Text className="min-w-0 flex-1 text-sm text-foreground">{categoryLabel(id)}</Text>
                    <Text className="text-xs text-muted-foreground">{count}</Text>
                  </Pressable>
                ))
              )}
            </View>
          )}
        </View>
      </ScrollView>

      {/* Footer — reset / apply */}
      <View className="flex-row items-center justify-between gap-2 border-t border-border px-4 py-3">
        <Button
          onPress={resetAdvanced}
          variant="ghost"
          size="sm"
          accessibilityRole="button"
        >
          <Text className={buttonTextClass('ghost')}>{t('action.reset')}</Text>
        </Button>
        <Button
          onPress={() => setAdvancedOpen(false)}
          accessibilityRole="button"
        >
          <Text className={buttonTextClass('default')}>{t('action.apply')}</Text>
        </Button>
      </View>
    </>
  );

  // ── Forms filter (SPEC-109) ──
  // Groups offered by the dialog: lemma, kana (Japanese only, when it differs
  // from the head), then conjugated forms (only when the language has any).
  const preferTraditional = getL2(baseCode(l2Lang.code)).display.traditional ?? false;
  const formOptions = useMemo(() => subsSearchFormOptions(allTerms, headTerm, kanaTerm, inflectedTerms, writtenTerms, hanForms, discoveredTerms, preferTraditional),
    [allTerms, headTerm, kanaTerm, inflectedTerms, writtenTerms, hanForms, discoveredTerms, preferTraditional]);

  const availableForms = formOptions[0]?.key === 'all' ? formOptions[0].terms : [];
  const hasFormsFilter = availableForms.length > 1 && !formsLoading;
  const customFormsSelected = selectedForms !== null;
  // The left pill always restores the unrestricted search. Expose the current
  // custom selection on the dialog button, rather than using color alone.
  const selectedFormsSummary = selectedForms === null ? null
    : selectedForms.length === 1 ? selectedForms[0]!
      : `${selectedForms.length}/${availableForms.length}`;
  const formsDialogLabel = selectedFormsSummary === null ? t('label.forms_to_include')
    : `${t('label.forms_to_include')}: ${selectedFormsSummary}`;

  const openFormsDialog = () => {
    setDraftForms(selectedForms ?? availableForms);
    setFormsDialogOpen(true);
  };

  const toggleDraftForm = (terms: string[]) => setDraftForms(previous => toggleSubsSearchFormGroup(previous, terms));
  const toggleFormGroupExpansion = (key: SubsSearchFormOption['key']) =>
    setExpandedFormGroups(previous => previous.includes(key) ? previous.filter(group => group !== key) : [...previous, key]);

  const applyDraftForms = () => {
    setSelectedForms(commitSubsSearchForms(draftForms, availableForms));
    setFormsDialogOpen(false);
  };

  const resetDraftForms = () => {
    // Reset restores All forms immediately (like the advanced-search Reset).
    setDraftForms(availableForms);
    setSelectedForms(null);
  };

  // All forms stays visible; individual forms live in the existing checklist.
  const formsFilterGroup = hasFormsFilter ? (
    <View className="flex-row items-center rounded-full bg-muted p-0.5">
      <Pressable
        onPress={() => setSelectedForms(null)}
        className={`rounded-full px-1.5 py-0.5 ${!customFormsSelected ? 'bg-primary/10' : ''}`}
        accessibilityRole="button"
        accessibilityState={{ selected: !customFormsSelected }}
        accessibilityLabel={t('msg.all_forms')}
      >
        <Text className={`text-[11px] font-medium ${!customFormsSelected ? 'text-primary' : 'text-muted-foreground'}`}>
          {t('msg.all_forms')}
        </Text>
      </Pressable>
      <Pressable
        onPress={openFormsDialog}
        className={`min-w-0 flex-row items-center gap-1 rounded-full px-2 py-0.5 ${customFormsSelected ? 'bg-primary/10' : ''}`}
        accessibilityRole="button"
        accessibilityState={{ expanded: formsDialogOpen, selected: customFormsSelected }}
        accessibilityLabel={formsDialogLabel}
      >
        {selectedFormsSummary !== null && (
          <Text className="max-w-20 text-[11px] font-medium text-primary" numberOfLines={1}>
            {selectedFormsSummary}
          </Text>
        )}
        <MoreHorizontal size={14} color={customFormsSelected ? ICON_PRIMARY : ICON_MUTED} />
      </Pressable>
    </View>
  ) : null;

  const formsModalContent = (
    <>
      <View className="flex-row items-center justify-between border-b border-border px-4 py-3">
        <View className="flex-row items-center gap-2">
          <MoreHorizontal size={16} color={ICON_PRIMARY} />
          <Text className="text-base font-bold text-foreground">{t('label.forms_to_include')}</Text>
        </View>
        <Dialog.Close className="rounded-full bg-muted p-2">
          <X size={16} color={ICON_MUTED} />
        </Dialog.Close>
      </View>

      <ScrollView className="max-h-[60vh] p-4">
        {formOptions.map(option => {
          const checked = subsSearchFormGroupChecked(draftForms, option.terms);
          const expanded = expandedFormGroups.includes(option.key);
          const direct = option.direct;
          const label = direct ? option.terms[0]! : t(option.labelKey);
          if (direct) return <Pressable key={option.key} onPress={() => toggleDraftForm(option.terms)}
            accessibilityRole="checkbox" accessibilityState={{checked}} accessibilityLabel={label}
            className="mb-2 flex-row items-center gap-2 rounded-lg border border-border px-4 py-3 active:bg-muted">
            <View className={`h-4 w-4 items-center justify-center rounded border ${checked ? 'border-primary bg-primary' : 'border-border'}`}>
              {checked && <Text className="text-[10px] font-bold text-primary-foreground">✓</Text>}
            </View>
            <Text className="flex-1 text-sm text-foreground">{label}</Text>
            <Text className="text-xs text-muted-foreground">{option.terms.length}</Text>
          </Pressable>;
          return <View key={option.key} className="mb-2 rounded-lg border border-border">
            <View className="flex-row items-center gap-2 px-2 py-1">
              <Pressable onPress={() => toggleDraftForm(option.terms)} accessibilityRole="checkbox"
                accessibilityState={{ checked }} accessibilityLabel={label} className="h-9 w-9 items-center justify-center">
                <View className={`h-4 w-4 items-center justify-center rounded border ${checked ? 'border-primary bg-primary' : 'border-border'}`}>
                  {checked && <Text className="text-[10px] font-bold text-primary-foreground">{checked === true ? '✓' : '−'}</Text>}
                </View>
              </Pressable>
              <Pressable onPress={() => toggleFormGroupExpansion(option.key)} accessibilityRole="button"
                accessibilityLabel={label} accessibilityState={{ expanded }} className="min-w-0 flex-1 flex-row items-center gap-2 py-2">
                <Text className="min-w-0 flex-1 text-sm font-medium text-foreground">{label}</Text>
                <Text className="text-xs text-muted-foreground">{option.terms.length}</Text>
                {expanded ? <ChevronDown size={14} color={ICON_MUTED} /> : <ChevronRight size={14} color={ICON_MUTED} />}
              </Pressable>
            </View>
            {expanded && <View className="border-t border-border px-3 py-1">
              {option.terms.map(term => {
                const active = draftForms.includes(term);
                const scriptLabels = option.termScriptLabelKeys?.[term]?.map(key => { const label = t(key); return label && label !== key ? label : key === 'setting.simplified' ? '简体' : '繁體'; });
                const formLabel = [term, ...(scriptLabels ?? [])].join(' · ');
                return <Pressable key={term} accessibilityRole="checkbox" accessibilityState={{ checked: active }} accessibilityLabel={formLabel}
                  onPress={() => toggleDraftForm([term])} className="flex-row items-center gap-2 rounded px-2 py-1.5 active:bg-muted">
                  <View className={`h-4 w-4 items-center justify-center rounded border ${active ? 'border-primary bg-primary' : 'border-border'}`}>
                    {active && <Text className="text-[10px] font-bold text-primary-foreground">✓</Text>}
                  </View>
                  <Text className="flex-1 text-sm text-foreground">{formLabel}</Text>
                </Pressable>;
              })}
            </View>}
          </View>;
        })}
      </ScrollView>

      <View className="flex-row items-center justify-between gap-2 border-t border-border px-4 py-3">
        <Button onPress={resetDraftForms} variant="ghost" size="sm" accessibilityRole="button">
          <Text className={buttonTextClass('ghost')}>{t('action.reset')}</Text>
        </Button>
        <Button onPress={applyDraftForms} accessibilityRole="button">
          <Text className={buttonTextClass('default')}>{t('action.apply')}</Text>
        </Button>
      </View>
    </>
  );

  const hasCurrentResults = pool.length > 0 && poolLookupRef.current === lookupKey;
  const panelState = subsSearchPanelState({
    hasCurrentResults,
    loading: waitingForForms || (!!searchTerm && (loading || requestedLookup !== lookupKey)),
    error: requestedLookup === lookupKey && !!error,
  });

  // ── Render (list-first, SPEC-082 Task 13) ──
  return (
    <View className="my-3 px-3" testID="subs-search-panel">
      {/* Nav bar — forms filter + content-filter pills on one line (web
          parity; wraps only when the row is too narrow) */}
      <View className="mb-2 flex-row flex-wrap items-center justify-center gap-1">
        {formsFilterGroup}

        {/* Content-filter pills (All / TV Shows / Entertainment / Other) — same
            segmented pattern as the forms toggle (SPEC-082 Task 6). */}
        <View className="flex-row flex-wrap items-center gap-1">
          {FILTER_PILLS.map((pill) => {
            const active = videoFilter === pill.key;
            return (
              <Pressable
                key={pill.key}
                onPress={() => {
                  setVideoFilter(pill.key);
                  // The list may shrink — reset to the first result (web parity).
                  setCurrentIndex(0);
                }}
                className={`rounded-full px-1.5 py-0.5 ${active ? 'bg-primary/10' : ''}`}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
              >
                <Text className={`text-[11px] font-medium ${active ? 'text-primary' : 'text-muted-foreground'}`}>
                  {t(pill.labelKey)}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Advanced search — opens the modal (custom terms / exclude terms /
            shows / categories), highlighted while any setting is active. */}
        <Pressable
          onPress={() => setAdvancedOpen(true)}
          className={`h-8 w-8 items-center justify-center rounded-full ${isAdvancedActive ? 'bg-primary/10' : ''}`}
          accessibilityRole="button"
          accessibilityState={{ selected: isAdvancedActive }}
          accessibilityLabel={t('action.advanced_search')}
        >
          <SlidersHorizontal size={16} color={isAdvancedActive ? ICON_PRIMARY : ICON_MUTED} />
        </Pressable>
      </View>

      {hasCurrentResults && !isPro && totalHits > FREE_SUBS_SEARCH_HITS && (
        <ProBanner reason={t('msg.free_word_examples_limit')} className="m-2" />
      )}

      {panelState === 'loading' ? (
        <View className="items-center justify-center py-8">
          <ActivityIndicator size="large" color={ICON_MUTED} />
        </View>
      ) : panelState === 'error' ? (
        <Text testID="subs-search-error" accessibilityRole="alert" className="py-3 text-sm text-muted-foreground">{error}</Text>
      ) : panelState === 'empty' || videos.length === 0 ? (
        <View className="py-8">
          <Text className="text-sm text-muted-foreground">{t('msg.no_results')}</Text>
        </View>
      ) : (
        <>
          {toolbar}

          {/* Result list — the default surface (max height like web's
              max-h-[70vh]); driven by the same filtered/sorted array as the
              player queue. Left/right-context and AI sorts render group
              headers (Tasks 9/10). */}
          <View style={{ maxHeight: Math.min(screenHeight * 0.55, 520) }}>
            <FlatList
              data={listItems}
              keyExtractor={(item) => (item.kind === 'header' ? `h-${item.key}` : String(item.video.id))}
              viewabilityConfig={viewabilityConfig}
              onViewableItemsChanged={onDemandViewable}
              renderItem={({ item }) => {
                if (item.kind === 'header') {
                  const collapsed = collapsedGroups.has(item.key);
                  const hasBulkControls = item.isFirst && allGroupKeys && allGroupKeys.length > 1;
                  const isAi = listSort === 'ai';
                  const aiInfo = isAi ? aiHeaderInfo?.get(item.key) : undefined;
                  return (
                    <Pressable
                      onPress={() => toggleGroup(item.key)}
                      className="mb-1 flex-row items-center gap-2 rounded-lg border border-border bg-muted/60 px-2 py-1.5"
                      accessibilityRole="button"
                      accessibilityState={{ expanded: !collapsed }}
                    >
                      {collapsed ? (
                        <ChevronRight size={14} color={ICON_MUTED} />
                      ) : (
                        <ChevronDown size={14} color={ICON_MUTED} />
                      )}
                      {isAi ? (
                        <View className="min-w-0 flex-1">
                          <Text className="truncate text-[11px] font-semibold text-foreground">
                            {aiInfo?.heading ?? item.key}
                          </Text>
                          {aiInfo?.pattern ? (
                            <Text className="truncate text-[10px] text-muted-foreground">
                              {aiInfo.pattern}
                            </Text>
                          ) : null}
                        </View>
                      ) : (
                        <>
                          <View className="h-5 min-w-5 items-center justify-center rounded bg-primary/15 px-1">
                            <Text className="text-[11px] font-semibold text-primary">{item.key}</Text>
                          </View>
                          <Text className="flex-1 truncate text-[11px] font-medium text-muted-foreground">
                            {listSort === 'leftContext' ? t('title.leftContext') : t('title.rightContext')}
                          </Text>
                        </>
                      )}
                      <Text className="rounded-full bg-foreground/5 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                        {item.count}
                      </Text>
                      {hasBulkControls && (
                        <View className="flex-row items-center gap-2">
                          <Pressable
                            onPress={collapseAll}
                            hitSlop={4}
                            accessibilityRole="button"
                          >
                            <Text className="text-[10px] font-semibold text-primary">{t('action.collapse_all')}</Text>
                          </Pressable>
                          <Pressable
                            onPress={expandAll}
                            hitSlop={4}
                            accessibilityRole="button"
                          >
                            <Text className="text-[10px] font-semibold text-primary">{t('action.expand_all')}</Text>
                          </Pressable>
                        </View>
                      )}
                    </Pressable>
                  );
                }

                const { videoIndex, video: listItem } = item;
                return (
                  <SubsSearchRow
                    video={listItem}
                    isActive={videoIndex === currentIndex}
                    onSelect={() => selectFromList(videoIndex)}
                    segments={rowSegments[videoIndex] ?? []}
                    highlightTerms={highlightTerms}
                    showTranslation={showTranslation}
                    translationStart={translationInput.rowStarts[videoIndex] ?? 0}
                    translations={listTranslations}
                  />
                );
              }}
            />
          </View>
        </>
      )}

      {/* ── Playback modal — the same shared modal the DeepSeek "Examples
          from Videos" chips open. Rendered through the native Dialog portal,
          so it sizes against the screen (wider on wide screens in multiline
          mode). The list stays mounted underneath (SPEC-082 Task 13). */}
      <SubsSearchPlaybackModal
        videos={filteredVideos}
        index={videoOpen ? currentIndex : null}
        onIndexChange={(i) => {
          if (i === null) {
            setVideoOpen(false);
          } else {
            setCurrentIndex(i);
          }
        }}
        highlightTerms={highlightTerms}
        autoplay={false}
        getLines={(v) => fullSubsMap[v.youtube_id] ?? v.subs_l2}
        onLoadFullSubtitles={handleLoadFullSubtitles}
        loadingFullSubs={loadingFullSubs}
        onVideoError={handleVideoError}
      />

      {/* ── Advanced search modal ── */}
      <Dialog.Root open={advancedOpen} onOpenChange={setAdvancedOpen}>
        <Dialog.Portal>
          {isMd ? (
            <View className="absolute inset-0" pointerEvents="box-none">
              <View className="min-h-0 flex-1 items-center justify-center px-4" pointerEvents="box-none">
                <View className="max-h-[92%] w-full max-w-lg overflow-hidden rounded-xl border border-border bg-background">
                  {advancedModalContent}
                </View>
              </View>
              <KeyboardHeightSpacer />
            </View>
          ) : (
            <Dialog.SheetContent className="max-h-[92%]" avoidKeyboard>
              {advancedModalContent}
            </Dialog.SheetContent>
          )}
        </Dialog.Portal>
      </Dialog.Root>

      {/* ── Forms filter modal (SPEC-109) ── */}
      <Dialog.Root
        open={formsDialogOpen}
        onOpenChange={(open) => {
          // Closing without Apply discards the draft.
          if (!open) setDraftForms(selectedForms ?? availableForms);
          setFormsDialogOpen(open);
        }}
      >
        <Dialog.Portal>
          {isMd ? (
            <View className="absolute inset-0 items-center justify-center px-4">
              <View className="w-full max-w-md overflow-hidden rounded-xl border border-border bg-background">
                {formsModalContent}
              </View>
            </View>
          ) : (
            <Dialog.SheetContent className="max-h-[80%]">
              {formsModalContent}
            </Dialog.SheetContent>
          )}
        </Dialog.Portal>
      </Dialog.Root>
    </View>
  );
}
