import { makeMobileSnippet } from '@/lib/saved-source-navigation';
import React, { useCallback, useMemo, useState } from 'react';
import { FlatList, ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ChevronDown, ChevronRight } from 'lucide-react-native';
import { useT } from '@/hooks/use-t';
import { useLanguage } from '@/contexts/LanguageContext';
import { useTextListTranslation } from '@/hooks/use-text-list-translation';
import { TokenizedText } from '@/components/TokenizedText';
import { SearchBar } from '@/components/ui/search-bar';
import { Pressable } from '@/components/ui/pressable';
import { Pills } from '@/components/ui/pills';
import { GrammarRow } from '@/components/grammar/GrammarRow';
import { ICON_MUTED } from '@/lib/theme-colors';
import {
  buildCategoryTree,
  categoryOptions,
  detailPath,
  filterRows,
  filtersFromQuery,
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

const PAGE_SIZE = 50;

/**
 * The grammar browser (SPEC-119 § Mobile port).
 *
 * Ported from `apps/web/src/components/grammar/grammar-browser.tsx`: the same scale pills, level
 * pills, keyword, advanced panel (field / level / lecture / 2025 category), list-or-categories
 * toggle, category accordion and 50-row pages. Two deliberate differences, both native:
 *
 * - every point is a **card** (the web table's below-`sm` layout) rather than a table row;
 * - filters are **screen state**, not a query string — a native screen has no shareable URL, and
 *   the stack keeps this screen mounted under the detail, so back restores the exact filters.
 *   The detail route still receives the encoded state so a deep link can order the neighbours.
 *
 * Filtering and the tree are local: `lib/grammar-data.ts` hands over the whole corpus once per
 * session and the domain module derives everything from it (the corpus is ~1.2 MB, as on web).
 */
export function GrammarBrowser({
  data,
  l2Code,
  initialQuery,
}: {
  data: GrammarData;
  l2Code: string;
  /** The filter state to open with (a `restore` link); absent means the defaults. */
  initialQuery?: string;
}) {
  const t = useT();
  const router = useRouter();

  const [state, setState] = useState(() => filtersFromQuery(initialQuery, '2025'));
  const [limit, setLimit] = useState(PAGE_SIZE);
  // A field-scoped keyword can only come from the advanced panel, so open it when the restored
  // state already carries one.
  const [advancedOpen, setAdvancedOpen] = useState(
    () => Boolean(filtersFromQuery(initialQuery, '2025').filters.field),
  );

  const { filters, view } = state;
  const scale = filters.scale;

  const update = useCallback(
    (patch: Partial<GrammarFilters>, nextView: GrammarView = view) => {
      let next: GrammarFilters = { ...filters, ...patch };
      if (next.scale !== filters.scale) {
        // Scale-specific filters do not survive a scale switch (SPEC-119 § Scale switch): the
        // category tree and its filters exist only on 2025, and the bands differ (2025 uses 7
        // where 2010 spells 7-9), so a band not on the target scale would empty the list.
        next = {
          ...next,
          category1: '',
          category2: '',
          category3: '',
          field: '',
          lecture: 'any',
        };
        if (!(levelBands(next.scale) as readonly string[]).includes(next.level)) {
          next.level = '';
        }
      }
      setLimit(PAGE_SIZE);
      setState({ filters: next, view: nextView });
    },
    [filters, view],
  );

  const rows = useMemo<GrammarRowData[]>(() => rowsFor(scale, data), [data, scale]);

  const visible = useMemo(
    () => filterRows(scale, rows, filters),
    [rows, scale, filters],
  );

  // The tree ignores the category filters themselves (they are what the tree sets) but honours
  // the rest, so its counts describe the current search.
  const treeSource = useMemo(
    () => filterRows(scale, rows, { ...filters, category1: '', category2: '', category3: '' }),
    [rows, scale, filters],
  );

  const tree = useMemo(
    () => (scale === '2025' ? buildCategoryTree(treeSource as GrammarItem2025[]) : []),
    [scale, treeSource],
  );

  const showTree = scale === '2025' && view === 'categories' && !hasNonCategoryFilter(filters);
  const shown = visible.slice(0, limit);

  const openDetail = useCallback(
    (row: GrammarRowData) => {
      const listQuery = filtersToQuery(filters, view);
      router.push(detailPath(rowKey(scale, row), scale, listQuery) as never);
    },
    [filters, router, scale, view],
  );

  // Keep the view the reader was in: clearing a filter in Categories returns the whole tree, not
  // the flat list.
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

  const levelOptions = [
    { value: '', label: t('label.all') },
    ...levelBands(scale).map((band) => ({ value: band, label: levelLabel(scale, band) })),
  ];

  return (
    <View className="flex-1">
      <View className="flex-row flex-wrap items-center justify-between gap-2 px-4 pt-4 pb-2">
        <Text className="text-3xl font-bold text-foreground">{t('title.grammar')}</Text>
        <Pills
          options={GRAMMAR_SCALES.map((value) => ({ value, label: `HSK ${value}` }))}
          value={scale}
          onChange={(next) => update({ scale: next })}
          label={t('label.scale')}
        />
      </View>

      <View className="px-4 pb-2">
        <Pills
          options={levelOptions}
          value={filters.level}
          onChange={(level) => update({ level })}
          label={t('label.level')}
        />
      </View>

      <View className="flex-row items-center gap-2 px-4 pb-2">
        <View className="min-w-0 flex-1">
          <SearchBar
            value={filters.q}
            onChangeText={(q) => update({ q })}
            placeholder={t('label.keyword')}
          />
        </View>
        <Pressable
          onPress={() => setAdvancedOpen((open) => !open)}
          accessibilityRole="button"
          accessibilityLabel={t('action.advanced_search')}
          accessibilityState={{ expanded: advancedOpen }}
          className="flex-row items-center gap-1 rounded-md border border-border px-2.5 py-1.5"
        >
          <Text className="text-sm text-muted-foreground">{t('action.advanced_search')}</Text>
          <ChevronDown
            size={14}
            color={ICON_MUTED}
            style={{ transform: [{ rotate: advancedOpen ? '180deg' : '0deg' }] }}
          />
        </Pressable>
      </View>

      {advancedOpen && (
        <AdvancedPanel
          items={data.items}
          filters={filters}
          onChange={(patch) => update(patch)}
          levelOptions={levelOptions}
        />
      )}

      <View className="flex-row items-center justify-between gap-2 px-4 pb-2">
        <Text className="text-xs text-muted-foreground">
          {t('action.grammar_points')}: {visible.length}
        </Text>
        {scale === '2025' && (
          <Pills
            options={[
              { value: 'list', label: t('label.list') },
              { value: 'categories', label: t('label.categories') },
            ]}
            value={view}
            onChange={(next) => {
              // Leaving the tree drops the category filter the tree applied: drilling into a
              // branch is how you navigate, not a filter the reader set.
              if (view === 'categories' && next === 'list') {
                update({ category1: '', category2: '', category3: '' }, next);
              } else {
                update({}, next);
              }
            }}
            label={t('label.categories')}
          />
        )}
      </View>

      {visible.length === 0 ? (
        <View className="mx-4 mt-4 items-center rounded-lg border border-dashed border-border p-8">
          <Text className="text-sm text-muted-foreground">{t('msg.no_grammar_matches')}</Text>
          <Pressable
            onPress={clearFilters}
            accessibilityRole="button"
            className="mt-3 rounded-md border border-border px-3 py-1.5"
          >
            <Text className="text-sm text-foreground">{t('action.clear_filters')}</Text>
          </Pressable>
        </View>
      ) : showTree ? (
        <ScrollView contentContainerStyle={{ paddingBottom: 24 }} className="flex-1">
          <View className="mx-4 overflow-hidden rounded-xl border border-border bg-card">
            <CategoryTree nodes={tree} l2Code={l2Code} onOpenNode={(node) => update(nodeFilterPatch(node))} onOpenRow={openDetail} />
          </View>
        </ScrollView>
      ) : (
        <FlatList
          data={shown}
          keyExtractor={(row) => `${scale}:${rowKey(scale, row)}`}
          contentContainerStyle={{ paddingBottom: 24 }}
          renderItem={({ item }) => (
            <View className="mb-3 px-4">
              <GrammarRow scale={scale} row={item} l2Code={l2Code} onOpen={() => openDetail(item)} />
            </View>
          )}
          ListFooterComponent={
            visible.length > limit ? (
              <View className="items-center pt-1">
                <Pressable
                  onPress={() => setLimit((n) => n + PAGE_SIZE)}
                  accessibilityRole="button"
                  className="rounded-md border border-border px-4 py-2"
                >
                  <Text className="text-sm text-foreground">{t('action.load_more')}</Text>
                </Pressable>
              </View>
            ) : null
          }
        />
      )}
    </View>
  );
}

// ── Advanced search ──────────────────────────────────────────────────────

function AdvancedPanel({
  items,
  filters,
  onChange,
  levelOptions,
}: {
  items: GrammarItem2025[];
  filters: GrammarFilters;
  onChange: (patch: Partial<GrammarFilters>) => void;
  levelOptions: { value: string; label: string }[];
}) {
  const t = useT();
  const scale = filters.scale;

  const fieldOptions = [
    { value: '', label: t('label.all_fields') },
    ...keywordFields(scale).map((field) => ({ value: field, label: field })),
  ];

  const lectureOptions = [
    { value: 'any', label: t('label.any') },
    { value: 'has', label: t('label.has_lecture') },
    { value: 'none', label: t('label.no_lecture') },
  ];

  const c1 = categoryOptions(items, 1);
  const c2 = categoryOptions(items, 2, { c1: filters.category1 });
  const c3 = categoryOptions(items, 3, { c1: filters.category1, c2: filters.category2 });
  const withAll = (options: string[]) => [
    { value: '', label: t('label.all') },
    ...options.map((name) => ({ value: name, label: name })),
  ];

  return (
    <View className="mx-4 mb-2 gap-3 rounded-xl border border-border bg-card p-3">
      <View>
        <Text className="mb-1 text-xs text-muted-foreground">{t('label.keyword_in_field')}</Text>
        <Pills
          options={fieldOptions}
          value={filters.field}
          onChange={(field) => onChange({ field })}
          label={t('label.keyword_in_field')}
        />
      </View>

      <View>
        <Text className="mb-1 text-xs text-muted-foreground">{t('label.level')}</Text>
        <Pills
          options={levelOptions}
          value={filters.level}
          onChange={(level) => onChange({ level })}
          label={t('label.level')}
        />
      </View>

      <View>
        <Text className="mb-1 text-xs text-muted-foreground">{t('label.lecture')}</Text>
        <Pills
          options={lectureOptions}
          value={filters.lecture}
          onChange={(lecture) => onChange({ lecture: lecture as GrammarFilters['lecture'] })}
          label={t('label.lecture')}
        />
      </View>

      {scale === '2025' && (
        <View className="gap-2">
          <Text className="text-xs text-muted-foreground">{t('label.category')}</Text>
          <Pills
            options={withAll(c1)}
            value={filters.category1}
            onChange={(category1) => onChange({ category1, category2: '', category3: '' })}
            label={t('label.category')}
          />
          {/* Each level stays disabled until its parent is chosen, as the web selects do. */}
          <Pills
            options={withAll(c2)}
            value={filters.category2}
            onChange={(category2) => onChange({ category2, category3: '' })}
            label={t('label.category')}
            disabled={!filters.category1}
          />
          <Pills
            options={withAll(c3)}
            value={filters.category3}
            onChange={(category3) => onChange({ category3 })}
            label={t('label.category')}
            disabled={!filters.category2}
          />
        </View>
      )}
    </View>
  );
}

// ── Category tree ────────────────────────────────────────────────────────

/**
 * The 2025 category accordion (SPEC-119 § Category browsing).
 *
 * Three levels deep, collapsed at level 1, and **the innermost level expands into the point cards
 * themselves** — the leaf is the list, not a link elsewhere. A branch shows its point count, and
 * opening one applies the equivalent category filter so the tree and a filtered flat list always
 * describe the same set. Only expanded nodes translate their label, via the same batched endpoint
 * the rest of the app uses.
 */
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
    // Outside the state updater: opening a branch also applies its category filter.
    if (willOpen) onOpenNode(node);
  };

  return (
    <View>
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
    </View>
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
  const { l1Lang, l2Lang } = useLanguage();
  const isOpen = open.has(keyOf(node));
  const translations = useTextListTranslation([node.name], l1Lang.code, l2Lang.code, true);
  const translation = translations?.[0] ?? '';

  return (
    <View className="border-b border-border/60 last:border-b-0">
      <Pressable
        onPress={() => onToggle(node)}
        accessibilityRole="button"
        accessibilityState={{ expanded: isOpen }}
        style={{ paddingLeft: 12 + depth * 14 }}
        className="flex-row items-center gap-2 py-2.5 pr-3"
      >
        <ChevronRight
          size={14}
          color={ICON_MUTED}
          style={{ transform: [{ rotate: isOpen ? '90deg' : '0deg' }] }}
        />
        <View className="min-w-0 flex-1">
          <TokenizedText ctx={{source:makeMobileSnippet('grammar')}} text={node.name} l2Code={l2Code} />
          {translation && translation !== node.name && (
            <Text className="text-[11px] text-muted-foreground">{translation}</Text>
          )}
        </View>
        <Text className="text-[11px] text-muted-foreground">{node.count}</Text>
      </Pressable>

      {isOpen && (
        <View className="border-t border-border/60">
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
          {node.rows.length > 0 && (
            <View className="gap-2 p-2">
              {node.rows.map((row) => (
                <GrammarRow
                  key={row.id}
                  scale="2025"
                  row={row}
                  l2Code={l2Code}
                  onOpen={() => onOpenRow(row)}
                />
              ))}
            </View>
          )}
          {node.children.length === 0 && node.rows.length === 0 && (
            <Text className="px-3 py-2 text-xs text-muted-foreground">
              {t('msg.no_grammar_matches')}
            </Text>
          )}
        </View>
      )}
    </View>
  );
}
