'use client';

import { useMemo, useState } from 'react';
import { ChevronDown, SlidersHorizontal } from 'lucide-react';
import {
  EMPTY_CONTENT_FACETS,
  youTubeCategoryLabel,
  type ContentFacets,
} from '@langplayer/shared';
import { useT } from '@/hooks/use-t';
import { useLanguage } from '@/providers/language-provider';
import { displayLanguageName } from '@/lib/language-data';
import { panel, reveal } from '@/components/ui/presentation';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

/** Radix Select rejects an empty-string item value, so "All" needs a token. */
const ALL = 'all';

interface ContentFilterBarProps {
  /** Selected YouTube category id, `null` = All categories. */
  category: number | null;
  /** Selected locale tag, `null` = All locales. */
  locale: string | null;
  /** Available options for this surface. */
  facets?: ContentFacets;
  onCategoryChange: (category: number | null) => void;
  onLocaleChange: (locale: string | null) => void;
}

/**
 * Category + Locale filter menus behind a "Filters" toggle (SPEC-140).
 *
 * The same control is used by the explore feed (next to the exclude-music
 * switch) and by the channels directory. It renders as a fragment: the toggle
 * button joins whatever row the caller puts it in, and the panel is `w-full`
 * so a wrapping parent drops it onto the next line, directly below the toggle.
 *
 * The menus use the app's standard shadcn `Select` (the same primitive the
 * TV-shows toolbar uses), so they behave and look like every other dropdown
 * in the app.
 */
export function ContentFilterBar({
  category,
  locale,
  facets = EMPTY_CONTENT_FACETS,
  onCategoryChange,
  onLocaleChange,
}: ContentFilterBarProps) {
  const t = useT();
  const { l1 } = useLanguage();
  const [open, setOpen] = useState(false);

  // A saved filter whose value is no longer in the catalog (content changed,
  // or the facets request failed) must still be listed, otherwise the menu
  // would show a value it cannot select and the user could not clear it.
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

  const activeCount = (category != null ? 1 : 0) + (locale != null ? 1 : 0);

  const categoryLabel = (id: number) =>
    youTubeCategoryLabel(id, t, (n) => t('label.category_n', { n }));

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="gap-1.5 aria-expanded:bg-highlight/60 aria-expanded:text-highlight-foreground"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls="content-filter-panel"
      >
        <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
        {t('label.filters')}
        {activeCount > 0 && (
          <span className="rounded-full bg-primary px-1.5 text-[10px] font-bold text-primary-foreground">
            {activeCount}
          </span>
        )}
        <ChevronDown
          className={`h-3.5 w-3.5 motion-safe:transition-transform motion-safe:ease-out ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </Button>

      {open && (
        <div
          id="content-filter-panel"
          className={`mt-1 flex w-full flex-wrap gap-4 p-4 ${panel} ${reveal}`}
        >
          <div className="flex min-w-[180px] flex-1 flex-col gap-1 sm:max-w-[240px]">
            <span className="text-xs font-medium text-muted-foreground">
              {t('label.category')}
            </span>
            <Select
              dir={l1.direction}
              value={category != null ? String(category) : ALL}
              onValueChange={(value) =>
                onCategoryChange(value === ALL ? null : Number(value))
              }
            >
              <SelectTrigger className="h-9 w-full" aria-label={t('label.category')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t('filter.all_categories')}</SelectItem>
                {categoryOptions.map((id) => (
                  <SelectItem key={id} value={String(id)}>
                    {categoryLabel(id)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex min-w-[180px] flex-1 flex-col gap-1 sm:max-w-[240px]">
            <span className="text-xs font-medium text-muted-foreground">
              {t('label.locale')}
            </span>
            <Select
              dir={l1.direction}
              value={locale ?? ALL}
              onValueChange={(value) => onLocaleChange(value === ALL ? null : value)}
            >
              <SelectTrigger className="h-9 w-full" aria-label={t('label.locale')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t('filter.all_locales')}</SelectItem>
                {localeOptions.map((tag) => (
                  <SelectItem key={tag} value={tag}>
                    {displayLanguageName(tag, l1.code)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      )}
    </>
  );
}
