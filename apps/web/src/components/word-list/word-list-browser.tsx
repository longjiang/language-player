'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { ChevronDown, ChevronRight, Loader2, Search, X } from 'lucide-react';
import {
  isHskWordListL2,
  posLabelKey,
  wordListScalesFor,
  type WordListLevel,
  type WordListPosGroup,
  type WordListResponse,
  type WordListScaleValue,
  type WordListWord,
} from '@langplayer/shared';
import { useT } from '@/hooks/use-t';
import { WordList } from '@/components/dictionary/word-list';
import { WordListCard } from '@/components/word-list/word-list-card';
import { WordListSkeleton } from '@/components/word-list/word-list-skeleton';
import {
  buildEntryRouteWithList,
  entryToNavItem,
  setWordListNav,
} from '@/lib/word-list-navigation';
import { log, logerr } from '@/lib/logger';
import {
  filtersFromParams,
  filtersKey,
  filtersToQuery,
  keywordFields,
  scaleHasPos,
  wordListRequestUrl,
  type WordListFilters,
  type WordListKeywordField,
  type WordListView,
} from '@/lib/word-list';

const GRID_COLUMNS = 'sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4';

/**
 * Upper bound on one page request. The Flask index is built on the first
 * request per language and process; measured cold builds reach ~23 s in
 * production (SPEC-126 § Risks), so the timeout is generous — its job is to
 * turn a hung request into the page's Retry state, not to cut off a slow
 * index build.
 */
const REQUEST_TIMEOUT_MS = 90_000;

interface WordListBrowserProps {
  l1: string;
  l2: string;
}

interface CategoryState {
  open: boolean;
  loading: boolean;
  words: WordListWord[];
  total: number;
}

/**
 * Study → Word List (SPEC-126).
 *
 * The chrome mirrors the grammar browser (scale pills, level pills, keyword,
 * advanced panel, list/category toggle) with two deliberate differences:
 * the rows are word cards, and there is no completion checkbox.
 *
 * The browser owns *all* of the data: the route ships an empty shell and this
 * component fetches the first page after hydration (SPEC-126 § States,
 * amended 2026-12-11). That is what keeps navigation instant — awaiting the
 * endpoint on the server let a cold Flask index build stall the whole document
 * past the edge timeout (a 504 "Inactivity Timeout" instead of the page).
 * The first paint is a skeleton, and a failed first fetch is an in-page notice
 * with Retry, never a server error page. Every filter change then fetches the
 * matching page from `/dictionary/word-list`, because the banded lists are too
 * large to ship as props (SPEC-126 § API). Filters are mirrored into the query
 * string so a filtered view is shareable and survives back/forward.
 */
export function WordListBrowser({ l1, l2 }: WordListBrowserProps) {
  const t = useT();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const queryString = searchParams.toString();

  const [filters, setFilters] = useState<WordListFilters>(() =>
    filtersFromParams(new URLSearchParams(queryString), l2),
  );
  const [data, setData] = useState<WordListResponse | null>(null);
  // Which filter set `data` describes. `null` until the first page arrives, so
  // the fetch effect runs on mount for every filter combination (including a
  // URL with filters, where the default view would be the wrong page).
  const [dataKey, setDataKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);
  const [advancedOpen, setAdvancedOpen] = useState(() => Boolean(filters.field));
  const [categories, setCategories] = useState<Record<string, CategoryState>>({});
  // The keyword is debounced: every keystroke would otherwise fetch a page
  // (unlike the grammar browser, which filters a prop client-side).
  const [keyword, setKeyword] = useState(filters.q);

  const currentKey = filtersKey(filters);
  // The fetch effect must not re-run when the URL sync produces an equal filter
  // object (that would cancel and restart the request); it reads the latest
  // filters through a ref instead.
  const filtersRef = useRef(filters);
  filtersRef.current = filters;
  const isHsk = isHskWordListL2(l2);
  const showViewToggle = scaleHasPos(filters.scale);

  const fetchPage = useCallback(
    async (active: WordListFilters, offset: number): Promise<WordListResponse> => {
      try {
        const response = await fetch(wordListRequestUrl(l2, active, offset), {
          cache: 'no-store',
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (!response.ok) {
          throw new Error(`word list responded ${response.status}`);
        }
        const next = (await response.json()) as WordListResponse;
        log('[LP Web] word list page loaded', {
          l2,
          scale: next.scale,
          level: active.level,
          q: active.q,
          field: active.field,
          pos: active.pos,
          offset,
          total: next.total,
          words: next.words.length,
          available: next.available,
        });
        return next;
      } catch (cause) {
        // non-info-level: a caught request failure — the URL and stack are what
        // identify which page/offset failed; the UI only shows Retry.
        logerr(
          '[LP Web] word list request failed',
          {
            l2,
            scale: active.scale,
            level: active.level,
            q: active.q,
            field: active.field,
            pos: active.pos,
            offset,
          },
          cause instanceof Error ? cause.stack ?? cause.message : String(cause),
        );
        throw cause;
      }
    },
    [l2],
  );

  // Back/forward and external URL changes re-read the filters.
  useEffect(() => {
    const parsed = filtersFromParams(new URLSearchParams(queryString), l2);
    setFilters((prev) =>
      filtersKey(prev) === filtersKey(parsed) && prev.view === parsed.view ? prev : parsed,
    );
  }, [queryString, l2]);

  // Fetch whenever the filter set diverges from what is on screen.
  useEffect(() => {
    if (dataKey === currentKey) return;
    let cancelled = false;

    setLoading(true);
    setError(null);
    fetchPage(filtersRef.current, 0)
      .then((next) => {
        if (cancelled) return;
        setData(next);
        setDataKey(currentKey);
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        setError(cause instanceof Error ? cause.message : String(cause));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [currentKey, dataKey, fetchPage, reloadToken]);

  const update = useCallback(
    (patch: Partial<WordListFilters>, nextView?: WordListView) => {
      let next: WordListFilters = {
        ...filters,
        ...patch,
        view: nextView ?? filters.view,
      };
      if (next.scale !== filters.scale) {
        // Scale-specific filters do not survive a scale switch: the HSK bands
        // differ between syllabi, POS exists only on 2025, and pinyin is not a
        // CEFR field (SPEC-126 § Scale switch).
        next = { ...next, level: '', pos: '', field: '', view: 'list' };
      }
      if (next.view === 'categories' && !scaleHasPos(next.scale)) {
        next = { ...next, view: 'list' };
      }
      setFilters(next);
      setCategories({});
      setAdvancedOpen((open) => open || Boolean(next.field));
      router.replace(`${pathname}?${filtersToQuery(next, l2)}`, { scroll: false });
    },
    [filters, pathname, router, l2],
  );

  // Keep the input in step with URL-driven changes (back/forward, Clear).
  useEffect(() => {
    setKeyword(filters.q);
  }, [filters.q]);

  useEffect(() => {
    if (keyword === filters.q) return;
    const timer = setTimeout(() => update({ q: keyword }), 300);
    return () => clearTimeout(timer);
  }, [keyword, filters.q, update]);

  const clearFilters = () =>
    update({ level: '', q: '', field: '', pos: '' });

  const loadMore = async () => {
    if (!data || loadingMore) return;
    setLoadingMore(true);
    try {
      const next = await fetchPage(filters, data.words.length);
      setData((prev) =>
        prev ? { ...next, words: [...prev.words, ...next.words] } : next,
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setLoadingMore(false);
    }
  };

  const reload = () => {
    setError(null);
    setDataKey(null);
    setReloadToken((token) => token + 1);
  };

  /** Navigate to the entry page, with this grid as the sidebar's nav source. */
  const openWord = (word: WordListWord) => {
    const entry = word.entry;
    if (!entry) return;

    const items = (data?.words ?? [])
      .flatMap((item) => (item.entry ? [entryToNavItem(item.entry)] : []));
    const current = entryToNavItem(entry);
    if (!items.some((item) => item.id === current.id)) items.push(current);

    setWordListNav(items, current.id, 'wordlist');
    router.push(
      buildEntryRouteWithList(
        l1,
        l2,
        entry.dictionary?.id ?? 'unknown',
        entry.id,
        current.id,
      ),
    );
  };

  const toggleCategory = async (group: WordListPosGroup) => {
    const existing = categories[group.key];
    if (existing?.open) {
      setCategories((prev) => ({ ...prev, [group.key]: { ...existing, open: false } }));
      return;
    }
    if (existing && existing.words.length > 0) {
      setCategories((prev) => ({ ...prev, [group.key]: { ...existing, open: true } }));
      return;
    }

    setCategories((prev) => ({
      ...prev,
      [group.key]: { open: true, loading: true, words: [], total: group.count },
    }));
    try {
      const next = await fetchPage({ ...filters, pos: group.key }, 0);
      setCategories((prev) => ({
        ...prev,
        [group.key]: {
          open: true,
          loading: false,
          words: next.words,
          total: next.total,
        },
      }));
    } catch (cause) {
      setCategories((prev) => ({
        ...prev,
        [group.key]: { open: true, loading: false, words: [], total: group.count },
      }));
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const loadMoreCategory = async (group: WordListPosGroup) => {
    const state = categories[group.key];
    if (!state) return;
    try {
      const next = await fetchPage(
        { ...filters, pos: group.key },
        state.words.length,
      );
      setCategories((prev) => ({
        ...prev,
        [group.key]: { ...state, words: [...state.words, ...next.words] },
      }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  // ── First paint: skeleton until the API answers ──────────────────────
  // Data-free, so it renders immediately on navigation; the route's
  // `loading.tsx` renders the same chrome while the chunk loads.
  if (!data && !error) {
    return <WordListSkeleton />;
  }

  // ── Error (no data to show) ──────────────────────────────────────────
  // A failed first page is an in-page notice with Retry — the route itself
  // renders normally, so the user never gets a server/proxy error document.
  if (!data) {
    return (
      <div className="mx-auto w-full max-w-5xl px-4 py-6">
        <h1 className="mb-4 text-2xl font-bold text-foreground">
          {t('title.word_list')}
        </h1>
        <div className="rounded-lg border border-border bg-card p-6 text-center">
          <p className="text-sm font-medium text-foreground">
            {t('msg.failed_to_load_word_list')}
          </p>
          {error && (
            <p className="mt-1 break-words text-xs text-muted-foreground">{error}</p>
          )}
          <button
            type="button"
            onClick={reload}
            className="mt-4 rounded-md border border-border px-3 py-1.5 text-sm text-foreground transition-colors hover:bg-muted"
          >
            {t('action.retry')}
          </button>
        </div>
      </div>
    );
  }

  const showCategories = filters.view === 'categories' && showViewToggle;
  const shownCount = data.words.length;

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-foreground">{t('title.word_list')}</h1>
        {isHsk && (
          <ScalePills l2={l2} value={filters.scale} onChange={(scale) => update({ scale })} />
        )}
      </div>

      <div className="mb-3 flex flex-col gap-3">
        <LevelChips
          levels={data.levels}
          value={filters.level}
          onChange={(level) => update({ level })}
        />
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              placeholder={t('label.keyword')}
              aria-label={t('label.keyword')}
              className="w-full rounded-md border border-border bg-background py-1.5 pl-8 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </label>
          <button
            type="button"
            onClick={() => setAdvancedOpen((open) => !open)}
            aria-expanded={advancedOpen}
            className="flex items-center gap-1 rounded-md border border-border px-2.5 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            {t('action.advanced_search')}
            <ChevronDown
              className={`h-3.5 w-3.5 transition-transform ${advancedOpen ? 'rotate-180' : ''}`}
            />
          </button>
          {showViewToggle && (
            <ViewToggle
              value={filters.view}
              onChange={(view) => update({}, view)}
            />
          )}
        </div>
      </div>

      {advancedOpen && (
        <AdvancedPanel
          data={data}
          filters={filters}
          l2={l2}
          onChange={(patch) => update(patch)}
          onClose={() => setAdvancedOpen(false)}
        />
      )}

      <p className="mb-2 text-xs text-muted-foreground">
        {t('label.words', { count: data.total })}
        {loading && <Loader2 className="ml-2 inline h-3 w-3 animate-spin" />}
      </p>

      {error && (
        <div className="mb-3 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {t('msg.failed_to_load_word_list')}
          {error && <span className="ml-1 opacity-70">({error})</span>}
          <button type="button" onClick={reload} className="ml-2 underline">
            {t('action.retry')}
          </button>
        </div>
      )}

      {data.total === 0 && !loading ? (
        <div className="rounded-lg border border-border bg-card p-8 text-center">
          <p className="text-sm text-muted-foreground">{t('msg.no_results')}</p>
          <button
            type="button"
            onClick={clearFilters}
            className="mt-3 rounded-md border border-border px-3 py-1.5 text-sm text-foreground transition-colors hover:bg-muted"
          >
            {t('action.clear_filters')}
          </button>
        </div>
      ) : showCategories ? (
        <div className="space-y-3">
          {data.posGroups.map((group) => {
            const state = categories[group.key];
            return (
              <div key={group.key} className="overflow-hidden rounded-lg border border-border bg-card">
                <button
                  type="button"
                  onClick={() => void toggleCategory(group)}
                  aria-expanded={Boolean(state?.open)}
                  className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm text-foreground transition-colors hover:bg-muted/50"
                >
                  <ChevronRight
                    className={`h-4 w-4 shrink-0 transition-transform ${state?.open ? 'rotate-90' : ''}`}
                  />
                  <span>{t(posLabelKey(group.key))}</span>
                  <span className="ml-auto rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                    {group.count}
                  </span>
                </button>
                {state?.open && (
                  <div className="border-t border-border p-3">
                    {state.loading ? (
                      <div className="flex justify-center py-6">
                        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                      </div>
                    ) : (
                      <>
                        <WordList layout="grid" columns={GRID_COLUMNS} className="gap-4">
                          {state.words.map((word) => (
                            <WordListCard
                              key={`${word.head}-${word.level}`}
                              word={word}
                              l1Code={l1}
                              l2Code={l2}
                              onClick={openWord}
                            />
                          ))}
                        </WordList>
                        {state.words.length < state.total && (
                          <div className="mt-3 flex justify-center">
                            <button
                              type="button"
                              onClick={() => void loadMoreCategory(group)}
                              className="rounded-md border border-border px-4 py-2 text-sm text-foreground transition-colors hover:bg-muted"
                            >
                              {t('action.load_more')}
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <>
          <WordList layout="grid" columns={GRID_COLUMNS} className="gap-4">
            {data.words.map((word) => (
              <WordListCard
                key={`${word.head}-${word.level}`}
                word={word}
                l1Code={l1}
                l2Code={l2}
                onClick={openWord}
              />
            ))}
          </WordList>
          {shownCount < data.total && (
            <div className="mt-4 flex justify-center">
              <button
                type="button"
                onClick={() => void loadMore()}
                disabled={loadingMore}
                className="rounded-md border border-border px-4 py-2 text-sm text-foreground transition-colors hover:bg-muted disabled:opacity-60"
              >
                {loadingMore ? <Loader2 className="h-4 w-4 animate-spin" /> : t('action.load_more')}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ── Scale switch ─────────────────────────────────────────────────────────

function ScalePills({
  l2,
  value,
  onChange,
}: {
  l2: string;
  value: WordListScaleValue;
  onChange: (next: WordListScaleValue) => void;
}) {
  const t = useT();
  const scales = wordListScalesFor(l2);
  return (
    <div
      role="radiogroup"
      aria-label={t('label.scale')}
      className="inline-flex rounded-full border border-border bg-muted p-0.5"
    >
      {scales.map((scale) => {
        const active = scale.value === value;
        return (
          <button
            key={scale.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(scale.value)}
            className={`rounded-full px-3 py-1 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              active
                ? 'bg-background text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {scale.label}
          </button>
        );
      })}
    </div>
  );
}

// ── Level chips ──────────────────────────────────────────────────────────

function LevelChips({
  levels,
  value,
  onChange,
}: {
  levels: WordListLevel[];
  value: string;
  onChange: (next: string) => void;
}) {
  const t = useT();
  const chip = (active: boolean) =>
    `rounded-full border px-2.5 py-0.5 text-xs transition-colors ${
      active
        ? 'border-primary bg-primary text-primary-foreground'
        : 'border-border text-muted-foreground hover:bg-muted'
    }`;
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t('label.level')}>
      <button
        type="button"
        onClick={() => onChange('')}
        aria-pressed={value === ''}
        className={chip(value === '')}
      >
        {t('label.all')}
      </button>
      {levels.map((level) => (
        <button
          key={level.value}
          type="button"
          onClick={() => onChange(level.value)}
          aria-pressed={value === level.value}
          className={chip(value === level.value)}
          title={`${level.count}`}
        >
          {level.label}
        </button>
      ))}
    </div>
  );
}

// ── View toggle ──────────────────────────────────────────────────────────

function ViewToggle({
  value,
  onChange,
}: {
  value: WordListView;
  onChange: (next: WordListView) => void;
}) {
  const t = useT();
  const options: { key: WordListView; label: string }[] = [
    { key: 'list', label: t('label.list') },
    { key: 'categories', label: t('label.categories') },
  ];
  return (
    <div className="inline-flex rounded-md border border-border" role="group">
      {options.map((option) => (
        <button
          key={option.key}
          type="button"
          onClick={() => onChange(option.key)}
          aria-pressed={value === option.key}
          className={`px-2.5 py-1.5 text-sm transition-colors first:rounded-l-md last:rounded-r-md ${
            value === option.key
              ? 'bg-muted text-foreground'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

// ── Advanced panel ───────────────────────────────────────────────────────

const SELECT = 'min-w-0 rounded-md border border-border bg-background px-2 py-1.5 text-sm text-foreground';

function AdvancedPanel({
  data,
  filters,
  l2,
  onChange,
  onClose,
}: {
  data: WordListResponse;
  filters: WordListFilters;
  l2: string;
  onChange: (patch: Partial<WordListFilters>) => void;
  onClose: () => void;
}) {
  const t = useT();
  const fields = keywordFields(l2);

  const fieldLabel = (field: WordListKeywordField) =>
    field === 'head'
      ? t('label.headword')
      : field === 'pinyin'
        ? t('label.pinyin')
        : t('label.all_fields');

  return (
    <div className="mb-4 rounded-lg border border-border bg-card p-3">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-medium text-foreground">{t('action.advanced_search')}</h2>
        <button
          type="button"
          onClick={onClose}
          className="rounded p-1 text-muted-foreground hover:text-foreground"
          aria-label={t('action.close')}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          {t('label.keyword_in_field')}
          <select
            value={filters.field}
            onChange={(event) =>
              onChange({ field: event.target.value as WordListKeywordField })
            }
            className={SELECT}
          >
            {fields.map((field) => (
              <option key={field || 'all'} value={field}>
                {fieldLabel(field)}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          {t('label.level')}
          <select
            value={filters.level}
            onChange={(event) => onChange({ level: event.target.value })}
            className={SELECT}
          >
            <option value="">{t('label.all')}</option>
            {data.levels.map((level) => (
              <option key={level.value} value={level.value}>
                {level.label}
              </option>
            ))}
          </select>
        </label>

        {data.hasPos && (
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            {t('label.part_of_speech')}
            <select
              value={filters.pos}
              onChange={(event) => onChange({ pos: event.target.value })}
              className={SELECT}
            >
              <option value="">{t('label.all')}</option>
              {data.posGroups.map((group) => (
                <option key={group.key} value={group.key}>
                  {t(posLabelKey(group.key))}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
    </div>
  );
}
