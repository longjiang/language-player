'use client';

import { SearchField } from '@/components/ui/search-field';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useLanguage } from '@/providers/language-provider';
import { useSavedWordsContext } from '@/providers/saved-words-provider';
import { useT } from '@/hooks/use-t';
import { languageName } from '@/lib/language-data';
import {
  BookOpen, Trash2, Download,
  Loader2, SlidersHorizontal, Ellipsis, Layers, ChevronRight, } from 'lucide-react';
import Link from 'next/link';
import { useReviewCounts } from '@/hooks/use-review-counts';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { SavedWordEntryCard } from '@/components/dictionary/saved-word-entry-card';
import { WordList } from '@/components/dictionary/word-list';
import { setWordListNav, savedWordToNavItem, buildEntryRouteWithList } from '@/lib/word-list-navigation';
import { decomposeWordId, resolveSavedEntrySnapshot, WORD_LIST_POS_KEYS, EMPTY_SAVED_WORD_FILTERS, hasSavedWordFilters, savedWordLevelOptions, SAVED_WORD_UNKNOWN_LEVEL, SAVED_WORD_UNKNOWN_POS, type SavedWordFilters } from '@langplayer/shared';
import type { SavedLexicalItemRecord } from '@langplayer/shared';
import { normalizeInstances } from '@/hooks/use-saved-words';
import { useSrs } from '@/providers/srs-provider';
import { webSavedWordMetadataStore } from '@/lib/saved-word-metadata-index';
import { PYTHON_API_URL } from '@/lib/api-url';
import { fetchSavedWordFilterMetadata, fetchSavedWordMetadataVersion, fetchExactSavedWordMetadata, savedWordFilterMetadata, useSavedWordMetadataIndex } from '@langplayer/utils';
import { getSrsReviewStatus } from '@langplayer/utils';
import type { SrsReviewStatus } from '@langplayer/utils';
import { log } from '@/lib/logger';

const STORAGE_KEY = 'zthSavedWords';

// ── Helpers ──────────────────────────────────────

// The SRS review-status dot is rendered by the shared DictionaryEntryCard
// (compact + full) via @langplayer/utils getSrsReviewStatus, so it is not
// computed here anymore.

// ── Page ─────────────────────────────────────────

/**
 * Saved Words page — vocabulary list for the current L2.
 * Route: /[l1]/[l2]/saved-words
 */
export default function SavedWordsPage() {
  const { l1, l2 } = useLanguage();
  const { savedWords, getSavedWords, clearSavedWords, loaded, metadataOwnerScope } = useSavedWordsContext();
  const router = useRouter();
  const t = useT();
  // The shared shell SRS store (ADR-0064) supplies every card's status: this
  // page resolves the dots once and passes them down rather than subscribing
  // each row to the SRS context.
  const { getCard } = useSrs();

  const [filterText, setFilterText] = useState('');
  const [filters, setFilters] = useState<SavedWordFilters>(EMPTY_SAVED_WORD_FILTERS);
  const [filterOpen, setFilterOpen] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const { loaded: reviewLoaded, counts, totalDue, reviewHref } = useReviewCounts();
  const activeFilters = hasSavedWordFilters(filters);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  const allWords = useMemo(() => getSavedWords(l2.code), [getSavedWords, l2.code]);

  const srsStatusByWordId = useMemo(() => {
    const map = new Map<string, SrsReviewStatus>();
    for (const w of allWords) map.set(w.id, getSrsReviewStatus(getCard(l2.code, w.id)));
    return map;
  }, [allWords, getCard, l2.code]);

  useEffect(() => {
    if (!loaded) return;
    log('[savedWords] page render state', {
      l1: l1.code,
      l2: l2.code,
      loaded,
      allWords: allWords.length,
      storeL2Keys: Object.keys(savedWords),
      counts: Object.fromEntries(
        Object.entries(savedWords).map(([code, words]) => [code, words.length]),
      ),
      jaCount: savedWords.ja?.length ?? 0,
      l2Count: savedWords[l2.code]?.length ?? 0,
    });
  }, [loaded, l1.code, l2.code, allWords.length, savedWords]);

  // Search the full roster before projecting bounded pages of verified
  // metadata matches. Normal visible-card loading still enriches ordinary lists.
  const candidates = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return q ? allWords.filter(w =>
      w.forms.some(f => f.toLowerCase().includes(q)) ||
      normalizeInstances(w).some(i => i.form.toLowerCase().includes(q) ||
        i.context.text.toLowerCase().includes(q) || i.context.videoTitle?.toLowerCase().includes(q))) : allWords;
  }, [allWords, filterText]);
  const toCandidate = useCallback((w: SavedLexicalItemRecord) => ({
    id: w.id, forms: [...w.forms, w.context?.form ?? ''],
  }), []);
  const seed = useCallback((w: SavedLexicalItemRecord) => {
    const entry=resolveSavedEntrySnapshot(w.id,l2.code,w.entrySnapshot)?.entry;
    return entry?savedWordFilterMetadata(entry):undefined;
  },[l2.code]);
  const getDate = useCallback((w: SavedLexicalItemRecord) => w.date, []);
  const loadVersion=useCallback(async(signal:AbortSignal,force:boolean)=>{
    const version=await fetchSavedWordMetadataVersion(l2.code,PYTHON_API_URL,signal,fetch,force);
    return version?{key:version,durable:true,batchSize:512,remoteVersion:version}:
      {key:'legacy-session',durable:false,batchSize:16,fallback:true};
  },[l2.code]);
  const resolveBatch=useCallback((batch:Parameters<typeof fetchSavedWordFilterMetadata>[0],version:import('@langplayer/utils').SavedWordMetadataVersion,signal:AbortSignal)=>
    version.remoteVersion?fetchExactSavedWordMetadata(batch,l2.code,PYTHON_API_URL,version.remoteVersion,signal):
      fetchSavedWordFilterMetadata(batch,l2.code,PYTHON_API_URL,signal),[l2.code]);
  const scan=useSavedWordMetadataIndex({roster:allWords,candidates,filters,l2:l2.code,owner:metadataOwnerScope,search:filterText,
    seed,getDate,toCandidate,loadVersion,resolveBatch,store:webSavedWordMetadataStore});
  const { words, unknownCount } = scan;
  const moreRef = useRef<HTMLDivElement>(null);
  const loadMoreRef = useRef(scan.loadMore);
  loadMoreRef.current = scan.loadMore;
  const canLoadMore = Boolean((filters.level || filters.pos) && scan.hasMore && !scan.loading && !scan.error);
  useEffect(() => {
    if (!canLoadMore || !moreRef.current) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) { observer.disconnect(); loadMoreRef.current(); }
    }, { rootMargin: '200px' });
    observer.observe(moreRef.current);
    return () => observer.disconnect();
  }, [canLoadMore, words.length]);

  // Group by date: today vs earlier
  const { today, earlier } = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const todayWords: SavedLexicalItemRecord[] = [];
    const earlierWords: SavedLexicalItemRecord[] = [];

    for (const w of words) {
      if (w.date >= startOfToday) {
        todayWords.push(w);
      } else {
        earlierWords.push(w);
      }
    }
    return { today: todayWords, earlier: earlierWords };
  }, [words]);

  const handleExport = () => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY) ?? '{}';
      const blob = new Blob([raw], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `saved-words-${l2.code}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch { /* ignore */ }
  };

  const handleClearAll = () => {
    clearSavedWords(l2.code);
    setConfirmClearOpen(false);
  };

  /** Navigate to the entry detail page for a saved word. */
  const handleWordClick = (word: SavedLexicalItemRecord) => {
    // Store the full saved-words list (not the filtered view) so the entry
    // page's sidebar always shows every saved word — a text filter narrowing
    // the visible list to one item used to make the sidebar disappear
    // entirely (isSidebarAvailable requires > 1 item).
    setWordListNav(allWords.map(w => savedWordToNavItem(w, l2.code)), word.id, 'saved');

    const decomposed = decomposeWordId(word.id, l2.code);
    if (decomposed) {
      router.push(buildEntryRouteWithList(l1.code, l2.code, decomposed.dict, decomposed.id, word.id));
    } else {
      // Unrecognized ID format — fall back to search by first form
      router.push(`/${l1.code}/${l2.code}/dictionary?q=${encodeURIComponent(word.forms[0] ?? '')}`);
    }
  };

  if (!loaded) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12 text-center text-muted-foreground">
        <Loader2 className="mx-auto h-5 w-5 animate-spin" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      {/* Header */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-3xl font-bold">{t('title.saved_words')}</h1>
          <p className="mt-1 text-muted-foreground">
            {t('msg.saved_words_desc', { count: allWords.length, l2: languageName(l2.code, l1.code) })}
          </p>
        </div>
        {allWords.length > 0 && <Link href={reviewHref}
          className="flex min-h-12 items-center gap-3 rounded-xl border bg-card px-3 py-2 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={reviewLoaded ? [t('title.review'), t('dashboard.review_total', { count: totalDue }), t('dashboard.review_new') + ' ' + counts.newCount, t('dashboard.review_learning') + ' ' + counts.againCount, t('dashboard.review_review') + ' ' + counts.reviewCount].join(', ') : t('title.review')}>
          <Layers className="h-5 w-5 text-muted-foreground" />
          <div>
            <div className="font-semibold text-sm">{reviewLoaded ? t('dashboard.review_total', { count: totalDue }) : t('msg.loading')}</div>
            {reviewLoaded && <div className="flex items-center gap-2 text-xs font-semibold tabular-nums">
              <span className="text-level5-text" title={t('dashboard.review_new')}>{counts.newCount}</span>
              <span className="text-level4-text" title={t('dashboard.review_learning')}>{counts.againCount}</span>
              <span className="text-level7-text" title={t('dashboard.review_review')}>{counts.reviewCount}</span>
            </div>}
          </div>
          <ChevronRight className="h-4 w-4 text-muted-foreground rtl:rotate-180" />
        </Link>}
      </div>

      {allWords.length === 0 ? (
        <div className="rounded-xl border border-dashed p-12 text-center">
          <BookOpen className="mx-auto h-12 w-12 text-muted-foreground/50" />
          <p className="mt-4 text-lg text-muted-foreground">
            {t('msg.no_saved_words')}
          </p>
          <p className="mt-1 text-sm text-muted-foreground/70">
            {t('msg.save_word_hint')}
          </p>
        </div>
      ) : (
        <>
          {/* Toolbar: filter input + actions */}
          <div className="mb-6 flex items-center gap-2">
            {/* Search/filter input */}
            <SearchField
              onClear={() => setFilterText('')}
              clearLabel={t('action.clear')}
              wrapperClassName="flex-1"
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder={t('placeholder.filter')}
              className="h-10 w-full rounded-lg border border-border bg-background pl-10 pr-3 text-sm placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
            />

            <Button variant={activeFilters ? 'default' : 'outline'} size="icon"
              aria-label={t('label.filters')} title={t('label.filters')} aria-pressed={activeFilters}
              onClick={() => setFilterOpen(true)}>
              <SlidersHorizontal className="h-4 w-4" />
            </Button>
            <Popover open={actionsOpen} onOpenChange={setActionsOpen}>
              <PopoverTrigger asChild>
                <Button variant="outline" size="icon" aria-label={t('action.more')} title={t('action.more')}>
                  <Ellipsis className="h-5 w-5" />
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-48 p-1">
                <Button variant="ghost" className="w-full justify-start gap-2" onClick={() => { setActionsOpen(false); handleExport(); }}>
                  <Download className="h-4 w-4" />{t('action.export')}
                </Button>
                <Button variant="ghost" className="w-full justify-start gap-2 text-destructive" onClick={() => { setActionsOpen(false); setConfirmClearOpen(true); }}>
                  <Trash2 className="h-4 w-4" />{t('action.clear_all')}
                </Button>
              </PopoverContent>
            </Popover>
          </div>
          {scan.unavailableCount > 0 && <p className="mb-4 text-sm text-muted-foreground" role="status">{t('msg.saved_words_filter_unavailable')} ({scan.unavailableCount.toLocaleString(l1.code)})</p>}
          {unknownCount > 0 && <p className="mb-4 text-sm text-muted-foreground" role="status">{t('msg.saved_words_unclassified')}</p>}
          <Dialog open={filterOpen} onOpenChange={setFilterOpen}>
            <DialogContent>
              <DialogHeader><DialogTitle>{t('label.filters')}</DialogTitle></DialogHeader>
              {([
                ['pos', 'label.part_of_speech', [...WORD_LIST_POS_KEYS.map(pos => [pos, t('pos.' + pos)]), [SAVED_WORD_UNKNOWN_POS, t('label.unknown')]]],
                ['level', 'label.level', [...savedWordLevelOptions(l2.code).map(level => [level, level]), [SAVED_WORD_UNKNOWN_LEVEL, t('label.unknown')]]],
                ['date', 'title.date', [['today', t('msg.today')], ['earlier', t('msg.earlier')], ['7', t('range.last_7_days')], ['30', t('range.last_30_days')]]],
              ] as const).map(([key, label, options]) => (
                <label key={key} className="flex flex-col gap-2 text-sm font-medium">
                  {t(label)}
                  <select className="h-10 rounded-md border border-border bg-background px-3 text-sm"
                    value={filters[key]} onChange={e => setFilters(prev => ({ ...prev, [key]: e.target.value }))}>
                    <option value="">{t('label.all')}</option>
                    {options.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
                  </select>
                </label>
              ))}
              <DialogFooter>
                <Button variant="outline" onClick={() => setFilters(EMPTY_SAVED_WORD_FILTERS)}>{t('action.reset')}</Button>
                <Button onClick={() => setFilterOpen(false)}>{t('action.close')}</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          {/* Word groups */}
          <div className="space-y-8">
            {today.length > 0 && (
              <SavedWordGroup
                label={t('msg.today')}
                words={today}
                l1Code={l1.code}
                l2Code={l2.code}
                srsStatusByWordId={srsStatusByWordId}
                onWordClick={handleWordClick}
              />
            )}

            {earlier.length > 0 && (
              <SavedWordGroup
                label={t('msg.earlier')}
                words={earlier}
                l1Code={l1.code}
                l2Code={l2.code}
                srsStatusByWordId={srsStatusByWordId}
                onWordClick={handleWordClick}
              />
            )}

            {words.length === 0 && !scan.loading && !scan.error && !scan.hasMore && (filterText.trim() || activeFilters) && (
              <div className="rounded-lg border border-dashed p-8 text-center">
                <p className="text-sm text-muted-foreground">{t('msg.no_results')}</p>
              </div>
            )}
          </div>
          {scan.loading && <div className="flex items-center justify-center gap-2 py-4 text-muted-foreground" role="status"><Loader2 className="h-4 w-4 animate-spin" />{t('msg.loading')} {scan.classified.toLocaleString(l1.code)}/{scan.total.toLocaleString(l1.code)}</div>}
          {scan.error && <div className="flex flex-col items-center gap-2 py-4 text-sm text-muted-foreground" role="status">
            <p>{t('error.something_went_wrong')}</p>
            <Button variant="outline" onClick={scan.retry}>{t('action.retry')}</Button>
          </div>}
          {canLoadMore && <div ref={moreRef} className="flex justify-center py-4">
            <Button variant="outline" onClick={scan.loadMore}>{t('action.load_more')}</Button>
          </div>}
        </>
      )}

      {/* Clear-all confirmation dialog */}
      <Dialog open={confirmClearOpen} onOpenChange={setConfirmClearOpen}>
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>{t('action.clear_all')}</DialogTitle>
            <DialogDescription>{t('msg.confirm_clear_words')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmClearOpen(false)}>
              {t('action.cancel')}
            </Button>
            <Button variant="destructive" onClick={handleClearAll}>
              {t('action.delete_all')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ── Sub-components ──────────────────────────────

/** Renders a group of saved words under a date heading. */
function SavedWordGroup({
  label,
  words,
  l1Code,
  l2Code,
  srsStatusByWordId,
  onWordClick,
}: {
  label: string;
  words: SavedLexicalItemRecord[];
  l1Code: string;
  l2Code: string;
  srsStatusByWordId: Map<string, SrsReviewStatus>;
  onWordClick: (word: SavedLexicalItemRecord) => void;
}) {
  return (
    <WordList
      label={label}
      count={words.length}
      layout="grid"
      columns="sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
      className="items-stretch gap-4"
    >
      {words.map((word) => (
        <SavedWordEntryCard
          key={`${word.id}-${word.date}`}
          word={word}
          l1Code={l1Code}
          l2Code={l2Code}
          srsStatus={srsStatusByWordId.get(word.id)}
          onClick={() => onWordClick(word)}
        />
      ))}
    </WordList>
  );
}

// ── Page ─────────────────────────────────────────
