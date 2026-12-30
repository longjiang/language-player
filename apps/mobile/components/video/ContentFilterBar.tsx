import { panel } from '@/components/ui/presentation';
import { cn } from '@/lib/utils';
import React, { useMemo, useState } from 'react';
import { View, Text } from 'react-native';
import { SlidersHorizontal, ChevronDown } from 'lucide-react-native';
import { EMPTY_CONTENT_FACETS, youTubeCategoryLabel, type ContentFacets } from '@langplayer/shared';
import { Pressable } from '@/components/ui/pressable';
import { DropdownPicker } from '@/components/ui/dropdown-picker';
import { useT } from '@/hooks/use-t';
import { useLanguage } from '@/contexts/LanguageContext';
import { localeDisplayName } from '@langplayer/shared';
import { usePalette } from '@/hooks/use-palette';
import { e2e } from '@/lib/e2e';

/** Native menu ids are strings; categories are numeric ids on the wire. */
const ALL = 'all';

interface ContentFilterBarProps {
  /** Selected YouTube category id, `null` = All categories. */
  category: number | null;
  /** Selected locale tag, `null` = All locales. */
  locale: string | null;
  /** Available options for this surface (defaults to "All" only). */
  facets?: ContentFacets;
  onCategoryChange: (category: number | null) => void;
  onLocaleChange: (locale: string | null) => void;
}

/**
 * Category + Locale filter menus behind a "Filters" toggle (SPEC-140).
 *
 * The same control is used by the Media/Explore feed (next to the
 * exclude-music switch) and by the channels directory. Both menus are the
 * app-wide native `DropdownPicker`, so they match every other select in the
 * app (iOS UIMenu / Android PopupMenu).
 */
export function ContentFilterBar({
  category,
  locale,
  facets = EMPTY_CONTENT_FACETS,
  onCategoryChange,
  onLocaleChange,
}: ContentFilterBarProps) {
  const t = useT();
  const colors = usePalette();
  const { l1Lang } = useLanguage();
  const [open, setOpen] = useState(false);

  // A saved filter whose value is no longer in the catalog (content changed,
  // or the facets request failed) must still be selectable, otherwise the
  // menu would show a value the user cannot clear.
  const categoryOptions = useMemo(() => {
    const values = [...facets.categories];
    if (category != null && !values.includes(category)) values.unshift(category);
    return values;
  }, [facets.categories, category]);

  const localeOptions = useMemo(() => {
    const values = [...facets.locales];
    if (locale && !values.includes(locale)) values.unshift(locale);
    return values;
  }, [facets.locales, locale]);

  const categoryLabel = (id: number) =>
    youTubeCategoryLabel(id, t, (n) => t('label.category_n', { n }));
  const localeLabel = (tag: string) => localeDisplayName(tag, l1Lang.code, t);

  const activeCount = (category != null ? 1 : 0) + (locale != null ? 1 : 0);

  // A fragment, not a wrapper View: the toggle joins the caller's row and the
  // panel (`w-full`) wraps onto the next line below it, exactly like the web
  // control. A wrapper would force the toggle onto its own row.
  return (
    <>
      <Pressable
        onPress={() => setOpen((value) => !value)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open, selected: activeCount > 0 }}
        className={`min-h-10 flex-row items-center gap-1.5 rounded-xl border px-3 py-1.5 active:bg-muted ${
          open || activeCount > 0 ? 'border-highlight-foreground bg-highlight/50' : 'border-border bg-card'
        }`}
        {...e2e('content-filter-toggle')}
      >
        <SlidersHorizontal size={14} color={colors.mutedForeground} />
        <Text className="text-sm text-foreground">{t('label.filters')}</Text>
        {activeCount > 0 && (
          <Text className="rounded-full bg-primary px-1.5 text-[10px] font-bold text-primary-foreground">
            {activeCount}
          </Text>
        )}
        <ChevronDown
          size={14}
          color={colors.mutedForeground}
          style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}
        />
      </Pressable>
      {open && (
        <View className={cn(panel, "mt-1 w-full flex-row flex-wrap gap-3 p-3")}>
          <View className="min-w-[140px] flex-1 gap-1">
            <Text className="self-start text-xs font-medium text-muted-foreground">{t('label.category')}</Text>
            <DropdownPicker
              value={category != null ? String(category) : ALL}
              options={[ALL, ...categoryOptions.map(String)]}
              getLabel={(value) =>
                value === ALL ? t('filter.all_categories') : categoryLabel(Number(value))
              }
              onChange={(value) => onCategoryChange(value === ALL ? null : Number(value))}
              compact
              accessibilityLabel={t('label.category')}
            />
          </View>

          <View className="min-w-[140px] flex-1 gap-1">
            <Text className="self-start text-xs font-medium text-muted-foreground">{t('label.locale')}</Text>
            <DropdownPicker
              value={locale ?? ALL}
              options={[ALL, ...localeOptions]}
              getLabel={(value) => (value === ALL ? t('filter.all_locales') : localeLabel(value))}
              onChange={(value) => onLocaleChange(value === ALL ? null : value)}
              compact
              accessibilityLabel={t('label.locale')}
            />
          </View>
        </View>
      )}
    </>
  );
}
