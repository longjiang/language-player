'use client';

import { SearchField } from '@/components/ui/search-field';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { ChevronDown, ChevronRight, X } from 'lucide-react';
import { useT } from '@/hooks/use-t';
import { snippetContext } from '@/lib/saved-source-navigation';
import { TokenizedText } from '@/components/tokenized-text';
import { GrammarRow, GrammarTableHeader } from '@/components/grammar/grammar-row';
import { useGrammarTranslation } from '@/components/grammar/use-grammar-translation';
import {
  buildCategoryTree,
  categoryOptions,
  detailHref,
  filterRows,
  filtersFromParams,
  filtersToQuery,
  hasNonCategoryFilter,
  keywordFields,
  levelBands,
  levelLabel,
  nodeFilterPatch,
  rowKey,
  rowsFor,
  type CategoryNode,
  type GrammarData,
  type GrammarFilters,
  type GrammarItem2025,
  type GrammarRow as GrammarRowData,
  type GrammarView,
} from '@/lib/grammar';
import { GRAMMAR_SCALES, type GrammarScale } from '@/lib/grammar-scale';
import type { GrammarLoadResult } from '@/lib/grammar-data';

const PAGE_SIZE = 50;

interface GrammarBrowserProps {
  l1: string;
  l2: string;
  result: GrammarLoadResult;
}

export function GrammarBrowser({ l1, l2, result }: GrammarBrowserProps) {
  const t = useT();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [state, setState] = useState(() => filtersFromParams(searchParams, '2025'));
  const [limit, setLimit] = useState(PAGE_SIZE);
  // A field-scoped keyword can only come from the advanced panel, so open it
  // when the URL already carries one.
  const [advancedOpen, setAdvancedOpen] = useState(
    () => Boolean(filtersFromParams(searchParams, '2025').filters.field),
  );

  // Keep the component in step with back/forward and any external URL change.
  // Depend on the query *string*, not the `searchParams` object: Next returns a
  // fresh identity on some renders, and an object dependency re-fires this
  // effect forever (state -> render -> new object -> effect -> state).
  const queryString = searchParams.toString();
  useEffect(() => {
    setState(filtersFromParams(new URLSearchParams(queryString), '2025'));
  }, [queryString]);

  const { filters, view } = state;
  const scale = filters.scale;

  const update = useCallback(
    (patch: Partial<GrammarFilters>, nextView: GrammarView = view) => {
      const next: GrammarFilters = { ...filters, ...patch };
      if (next.scale !== filters.scale) {
        // Scale-specific filters do not survive a scale switch (SPEC-119 §
        // Scale switch): the category tree and its filters exist only on 2025.
        next.category1 = '';
        next.category2 = '';
        next.category3 = '';
        next.field = '';
        next.lecture = 'any';
        // The bands differ (2025 uses 7 where 2010 spells 7-9), so a band that
        // is not on the target scale would silently empty the list.
        if (!(levelBands(next.scale) as readonly string[]).includes(next.level)) {
          next.level = '';
        }
      }
      setLimit(PAGE_SIZE);
      // Apply the state now and let the URL follow: the result list must not
      // wait for the router round-trip, and the sync effect below reconciles
      // from `searchParams` once the navigation lands.
      setState({ filters: next, view: nextView });
      router.replace(`${pathname}?${filtersToQuery(next, nextView)}`, { scroll: false });
    },
    [filters, pathname, router, view],
  );

  const data: GrammarData | null = result.ok ? result.data : null;

  const rows = useMemo<GrammarRowData[]>(
    () => (data ? rowsFor(scale, data) : []),
    [data, scale],
  );

  const visible = useMemo(
    () => (data ? filterRows(scale, rows, filters) : []),
    [data, rows, scale, filters],
  );

  // The tree ignores the category filters themselves (they are what the tree
  // sets) but honours the rest, so the counts describe the current search.
  const treeSource = useMemo(
    () => (data
      ? filterRows(scale, rows, { ...filters, category1: '', category2: '', category3: '' })
      : []),
    [data, rows, scale, filters],
  );

  const tree = useMemo(
    () => (scale === '2025'
      ? buildCategoryTree(treeSource as GrammarItem2025[])
      : []),
    [scale, treeSource],
  );

  const showTree = scale === '2025' && view === 'categories' && !hasNonCategoryFilter(filters);
  const shown = visible.slice(0, limit);

  const openDetail = (row: GrammarRowData) => {
    const listQuery = filtersToQuery(filters, view);
    router.push(detailHref(l1, l2, scale, rowKey(scale, row), listQuery));
  };

  // Keep the view the reader was in: clearing a filter in Categories returns
  // the whole tree, not the flat list. Routed through `update` so the state and
  // the URL are written the same way as every other filter change.
  const clearFilters = () =>
    update({
      level: '',
      q: '',
      field: '',
      category1: '',
      category2: '',
      category3: '',
      lecture: 'any',
    });

  if (!result.ok) {
    return (
      <div className="mx-auto w-full max-w-5xl px-4 py-10">
        <div className="rounded-lg border border-border bg-card p-6 text-center">
          <p className="text-sm text-muted-foreground">{result.error}</p>
          <button
            type="button"
            onClick={() => router.refresh()}
            className="mt-4 rounded-md border border-border px-3 py-1.5 text-sm text-foreground transition-colors hover:bg-muted"
          >
            {t('action.retry')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-semibold text-foreground">{t('title.grammar')}</h1>
        <ScalePills value={scale} onChange={(next) => update({ scale: next })} />
      </div>

      <div className="mb-3 flex flex-col gap-3">
        <LevelChips scale={scale} value={filters.level} onChange={(level) => update({ level })} />
        <div className="flex items-center gap-2">
          <SearchField
            onClear={() => update({ q: '' })}
            clearLabel={t('action.clear')}
            wrapperClassName="flex-1"
            type="search"
            value={filters.q}
            onChange={(event) => update({ q: event.target.value })}
            placeholder={t('label.keyword')}
            aria-label={t('label.keyword')}
            className="w-full rounded-md border border-border bg-background py-1.5 pl-8 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          />
          <button
            type="button"
            onClick={() => setAdvancedOpen((open) => !open)}
            aria-expanded={advancedOpen}
            className="flex items-center gap-1 rounded-md border border-border px-2.5 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            {t('action.advanced_search')}
            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${advancedOpen ? 'rotate-180' : ''}`} />
          </button>
          {scale === '2025' && (
            <ViewToggle
              value={view}
              onChange={(next) => {
                // Leaving the tree drops the category filter the tree applied.
                // Drilling into a branch is how you navigate the tree, not a
                // filter the reader set, so the flat list comes back complete.
                if (view === 'categories' && next === 'list') {
                  update({ category1: '', category2: '', category3: '' }, next);
                } else {
                  update({}, next);
                }
              }}
            />
          )}
        </div>
      </div>

      {advancedOpen && (
        <AdvancedPanel
          data={data!}
          filters={filters}
          onChange={(patch) => update(patch)}
          onClose={() => setAdvancedOpen(false)}
        />
      )}

      <p className="mb-2 text-xs text-muted-foreground">
        {t('action.grammar_points')}: {visible.length}
      </p>

      {visible.length === 0 ? (
        <div className="rounded-lg border border-border bg-card p-8 text-center">
          <p className="text-sm text-muted-foreground">{t('msg.no_grammar_matches')}</p>
          <button
            type="button"
            onClick={clearFilters}
            className="mt-3 rounded-md border border-border px-3 py-1.5 text-sm text-foreground transition-colors hover:bg-muted"
          >
            {t('action.clear_filters')}
          </button>
        </div>
      ) : showTree ? (
        <div className="overflow-hidden rounded-lg border border-border bg-card">
          <CategoryTree
            nodes={tree}
            l2Code={l2}
            onOpenNode={(node) => update(nodeFilterPatch(node))}
            onOpenRow={openDetail}
          />
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-border bg-card">
          <GrammarTableHeader />
          <ul>
            {shown.map((row) => (
              <GrammarRow
                key={`${scale}:${rowKey(scale, row)}`}
                scale={scale}
                row={row}
                l2Code={l2}
                onOpen={() => openDetail(row)}
              />
            ))}
          </ul>
        </div>
      )}

      {!showTree && visible.length > limit && (
        <div className="mt-4 flex justify-center">
          <button
            type="button"
            onClick={() => setLimit((n) => n + PAGE_SIZE)}
            className="rounded-md border border-border px-4 py-2 text-sm text-foreground transition-colors hover:bg-muted"
          >
            {t('action.load_more')}
          </button>
        </div>
      )}
    </div>
  );
}

// ── Scale switch ─────────────────────────────────────────────────────────

function ScalePills({
  value,
  onChange,
}: {
  value: GrammarScale;
  onChange: (next: GrammarScale) => void;
}) {
  const t = useT();
  return (
    <div
      role="radiogroup"
      aria-label={t('label.scale')}
      className="inline-flex rounded-full border border-border bg-muted p-0.5"
    >
      {GRAMMAR_SCALES.map((scale) => {
        const active = scale === value;
        return (
          <button
            key={scale}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(scale)}
            className={`rounded-full px-3 py-1 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              active ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            HSK {scale}
          </button>
        );
      })}
    </div>
  );
}

// ── Level chips ──────────────────────────────────────────────────────────

function LevelChips({
  scale,
  value,
  onChange,
}: {
  scale: GrammarScale;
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
      <button type="button" onClick={() => onChange('')} aria-pressed={value === ''} className={chip(value === '')}>
        {t('label.all')}
      </button>
      {levelBands(scale).map((band) => (
        <button
          key={band}
          type="button"
          onClick={() => onChange(band)}
          aria-pressed={value === band}
          className={chip(value === band)}
        >
          {levelLabel(scale, band)}
        </button>
      ))}
    </div>
  );
}

// ── View toggle (2025 only) ──────────────────────────────────────────────

function ViewToggle({ value, onChange }: { value: GrammarView; onChange: (next: GrammarView) => void }) {
  const t = useT();
  const options: { key: GrammarView; label: string }[] = [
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
            value === option.key ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

// ── Advanced search ──────────────────────────────────────────────────────

const SELECT = 'min-w-0 rounded-md border border-border bg-background px-2 py-1.5 text-sm text-foreground';

function AdvancedPanel({
  data,
  filters,
  onChange,
  onClose,
}: {
  data: GrammarData;
  filters: GrammarFilters;
  onChange: (patch: Partial<GrammarFilters>) => void;
  onClose: () => void;
}) {
  const t = useT();
  const scale = filters.scale;
  const fields = keywordFields(scale);

  const c1 = categoryOptions(data.items, 1);
  const c2 = categoryOptions(data.items, 2, { c1: filters.category1 });
  const c3 = categoryOptions(data.items, 3, { c1: filters.category1, c2: filters.category2 });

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

      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1 text-xs text-muted-foreground">
          {t('label.keyword_in_field')}
          <div className="flex gap-2">
            <SearchField
              onClear={() => onChange({ q: '' })}
              clearLabel={t('action.clear')}
              wrapperClassName="flex-1"
              aria-label={t('label.keyword_in_field')}
              type="search"
              value={filters.q}
              onChange={(event) => onChange({ q: event.target.value })}
              className="rounded-md border border-border bg-background px-2 py-1.5 text-sm text-foreground"
            />
            <select
              value={filters.field}
              onChange={(event) => onChange({ field: event.target.value })}
              aria-label={t('label.all_fields')}
              className={`${SELECT} max-w-[45%]`}
            >
              <option value="">{t('label.all_fields')}</option>
              {fields.map((field) => (
                <option key={field} value={field}>{field}</option>
              ))}
            </select>
          </div>
        </div>

        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          {t('label.level')}
          <select value={filters.level} onChange={(event) => onChange({ level: event.target.value })} className={SELECT}>
            <option value="">{t('label.all')}</option>
            {levelBands(scale).map((band) => (
              <option key={band} value={band}>{levelLabel(scale, band)}</option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          {t('label.lecture')}
          <select
            value={filters.lecture}
            onChange={(event) => onChange({ lecture: event.target.value as GrammarFilters['lecture'] })}
            className={SELECT}
          >
            <option value="any">{t('label.any')}</option>
            <option value="has">{t('label.has_lecture')}</option>
            <option value="none">{t('label.no_lecture')}</option>
          </select>
        </label>

        {scale === '2025' && (
          <div className="flex flex-col gap-1 text-xs text-muted-foreground">
            {t('label.category')}
            <div className="grid grid-cols-3 gap-1">
              <select
                value={filters.category1}
                onChange={(event) => onChange({
                  category1: event.target.value, category2: '', category3: '',
                })}
                aria-label={t('label.category')}
                className={SELECT}
              >
                <option value="">{t('label.all')}</option>
                {c1.map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
              <select
                value={filters.category2}
                disabled={!filters.category1}
                onChange={(event) => onChange({ category2: event.target.value, category3: '' })}
                aria-label={t('label.category')}
                className={`${SELECT} disabled:opacity-50`}
              >
                <option value="">{t('label.all')}</option>
                {c2.map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
              <select
                value={filters.category3}
                disabled={!filters.category2}
                onChange={(event) => onChange({ category3: event.target.value })}
                aria-label={t('label.category')}
                className={`${SELECT} disabled:opacity-50`}
              >
                <option value="">{t('label.all')}</option>
                {c3.map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Category tree ────────────────────────────────────────────────────────

function CategoryTree({
  nodes,
  l2Code,
  onOpenNode,
  onOpenRow,
}: {
  nodes: CategoryNode[];
  l2Code: string;
  onOpenNode: (node: CategoryNode) => void;
  onOpenRow: (row: GrammarRowData) => void;
}) {
  // Paths the user has opened. Level 1 starts collapsed (SPEC-119).
  const [open, setOpen] = useState<Set<string>>(new Set());
  const keyOf = (node: CategoryNode) => node.path.join('\u0000');

  const toggle = (node: CategoryNode) => {
    const key = keyOf(node);
    const willOpen = !open.has(key);
    setOpen((prev) => {
      const next = new Set(prev);
      if (willOpen) next.add(key);
      else next.delete(key);
      return next;
    });
    // Outside the state updater: opening a branch also applies its category
    // filter, and navigating from inside an updater updates `Router` while
    // `CategoryTree` is rendering (React: "Cannot update a component while
    // rendering a different component").
    if (willOpen) onOpenNode(node);
  };

  return (
    <ul className="divide-y divide-border">
      {nodes.map((node) => (
        <TreeNode
          key={keyOf(node)}
          node={node}
          open={open}
          keyOf={keyOf}
          onToggle={toggle}
          l2Code={l2Code}
          onOpenRow={onOpenRow}
          depth={0}
        />
      ))}
    </ul>
  );
}

function TreeNode({
  node,
  open,
  keyOf,
  onToggle,
  l2Code,
  onOpenRow,
  depth,
}: {
  node: CategoryNode;
  open: Set<string>;
  keyOf: (node: CategoryNode) => string;
  onToggle: (node: CategoryNode) => void;
  l2Code: string;
  onOpenRow: (row: GrammarRowData) => void;
  depth: number;
}) {
  const t = useT();
  const isOpen = open.has(keyOf(node));
  const translation = useGrammarTranslation(node.name);

  return (
    <li>
      <button
        type="button"
        onClick={() => onToggle(node)}
        aria-expanded={isOpen}
        style={{ paddingLeft: 12 + depth * 18 }}
        className="flex w-full items-center gap-2 py-2 pr-3 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {isOpen
          ? <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          : <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
        <span className="min-w-0 flex-1">
          <span className="block text-sm text-foreground">
            <TokenizedText context={snippetContext('grammar','Grammar')} text={node.name} l2Code={l2Code} inline inheritSize />
          </span>
          {translation && translation !== node.name && (
            <span className="block truncate text-[11px] text-muted-foreground">{translation}</span>
          )}
        </span>
        <span className="shrink-0 text-[11px] text-muted-foreground">{node.count}</span>
      </button>

      {isOpen && (
        <div className="border-t border-border/60">
          {node.children.length > 0 && (
            <ul className="divide-y divide-border/60">
              {node.children.map((child) => (
                <TreeNode
                  key={keyOf(child)}
                  node={child}
                  open={open}
                  keyOf={keyOf}
                  onToggle={onToggle}
                  l2Code={l2Code}
                  onOpenRow={onOpenRow}
                  depth={depth + 1}
                />
              ))}
            </ul>
          )}
          {node.rows.length > 0 && (
            <ul className="bg-muted/20">
              {node.rows.map((row) => (
                <GrammarRow
                  key={row.id}
                  scale="2025"
                  row={row}
                  l2Code={l2Code}
                  onOpen={() => onOpenRow(row)}
                />
              ))}
            </ul>
          )}
          {node.children.length === 0 && node.rows.length === 0 && (
            <p className="px-3 py-2 text-xs text-muted-foreground">{t('msg.no_grammar_matches')}</p>
          )}
        </div>
      )}
    </li>
  );
}
