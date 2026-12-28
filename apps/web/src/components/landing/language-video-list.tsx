'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useLocale } from 'next-intl';
import { ChevronDown, Search, Video, X } from 'lucide-react';
import { useT } from '@/hooks/use-t';
import { detectBrowserL1 } from '@/lib/docs-locale';
import { flagEmoji, languageName } from '@/lib/language-data';
import { PYTHON_API_URL } from '@/lib/api-url';
import { log, logerr } from '@/lib/logger';
import { LANGUAGE_VIDEO_COUNTS } from '@/data/language-video-counts';
import { LANGUAGE_FAMILIES, LANGUAGE_FAMILY_KEYS } from '@/data/language-families';
import { CONTENT_L2_COUNT, POPULAR_L2S, isExperimentalL2 } from '@langplayer/shared';

/**
 * Alphabetical list of languages with flags + video counts (ARCH-025).
 *
 * The static map is the first-paint / API-down fallback; the live counts come
 * from the daily-refreshed `language_video_counts` matview via
 * `GET /stats/language-video-counts` (SPEC-105).
 */
export function LanguageVideoList({ compact = false }: { compact?: boolean }) {
  const locale = useLocale();
  const t = useT();
  const [l1Code, setL1Code] = useState('en');
  const [counts, setCounts] = useState<Record<string, number>>(
    () => ({ ...LANGUAGE_VIDEO_COUNTS }),
  );
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState('');
  const openButton = useRef<HTMLButtonElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const linkL1 = compact ? locale : l1Code;
  const numberFormat = new Intl.NumberFormat(locale);

  // Use the browser's language as L1 when it's supported, otherwise English.
  useEffect(() => {
    setL1Code(detectBrowserL1(navigator.languages?.join(',') ?? navigator.language));
  }, []);

  // Live per-language counts; only override the curated keys so the list shape
  // (families, names) stays the same.
  useEffect(() => {
    const controller = new AbortController();
    fetch(`${PYTHON_API_URL}/stats/language-video-counts`, {
      signal: controller.signal,
    })
      .then((res) =>
        res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`)),
      )
      .then((data: { counts?: Record<string, number> }) => {
        const live = data?.counts;
        if (!live) return;
        setCounts((prev) => {
          const next = { ...prev };
          for (const code of Object.keys(next)) {
            const value = live[code];
            if (typeof value === 'number') next[code] = value;
          }
          return next;
        });
        log('live language video counts loaded');
      })
      .catch((err: unknown) => {
        if ((err as Error)?.name !== 'AbortError') {
          logerr('live language video counts failed; using snapshot', err);
        }
      });
    return () => controller.abort();
  }, []);

  useEffect(() => { if (expanded) searchInput.current?.focus(); }, [expanded]);

  const languages = Object.entries(counts)
    .map(([code, videoCount]) => ({
      code,
      videoCount,
      name: languageName(code, locale),
      family: LANGUAGE_FAMILIES[code] ?? 'Other',
    }))
    .sort((a, b) => a.name.localeCompare(b.name, locale));

  const families = new Map<string, typeof languages>();
  for (const language of languages) {
    const needle = query.trim().toLocaleLowerCase(locale);
    if (compact && needle && ![language.code, language.name, languageName(language.code)].some((name) => name.toLocaleLowerCase(locale).includes(needle))) continue;
    const group = families.get(language.family) ?? [];
    group.push(language);
    families.set(language.family, group);
  }
  const sortedFamilies = [...families.entries()].sort((a, b) => a[0].localeCompare(b[0], locale));

  const closeDirectory = () => {
    setExpanded(false);
    setQuery('');
    openButton.current?.focus();
  };
  const directory = (
    <div className="space-y-10">
      {compact && !sortedFamilies.length && (
        <p role="status" className="text-sm text-muted-foreground">{t('msg.no_languages_match')}</p>
      )}
      {sortedFamilies.map(([family, languages]) => (
        <section key={family}>
          <h3 className="mb-4 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
            {t(LANGUAGE_FAMILY_KEYS[family] ?? family)}
          </h3>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {languages.map(({ code, videoCount, name }) => (
              <li
                key={code}
                className="rounded-xl border border-border bg-surface transition-shadow hover:shadow-md dark:bg-surface-dark-secondary"
              >
                <Link href={`/${linkL1}/${code}`} prefetch={!compact ? undefined : false} className="flex min-h-11 items-center gap-2 px-3 py-3 sm:gap-3 sm:px-4">
                  <span className="text-xl leading-none" aria-hidden="true">
                    {flagEmoji(code)}
                  </span>
                  <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
                    <span className="truncate font-medium">{name}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">{code}</span>
                  </span>
                  {isExperimentalL2(code) && (
                    <span className="max-w-24 truncate rounded-full border border-warm-500/30 bg-warm-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-warm-600 dark:text-warm-400">
                      {t('label.experimental')}
                    </span>
                  )}
                  <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                    <Video className="h-3.5 w-3.5" aria-hidden="true" />
                    {numberFormat.format(videoCount)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
  if (!compact) return directory;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-bold sm:text-3xl">{t('landing.choose_learning_language')}</h2>
        <button type="button" ref={openButton} aria-expanded={expanded} aria-controls="landing-language-directory"
          onClick={() => expanded ? closeDirectory() : setExpanded(true)}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border px-3 text-sm font-semibold text-brand-700 dark:text-brand-300 hover:bg-accent focus-visible:ring-ring">
          {t('msg.all_languages_count', { count: CONTENT_L2_COUNT })}<ChevronDown className={'h-4 w-4 ' + (expanded ? 'rotate-180' : '')} aria-hidden="true" />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {POPULAR_L2S.slice(0, 6).map((code) => (
          <Link key={code} href={`/${linkL1}/${code}`} prefetch={false} className="group relative min-h-32 overflow-hidden rounded-xl bg-muted text-white shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/img/landing/${code}.webp`} alt="" className="absolute inset-0 h-full w-full object-cover motion-safe:transition-transform motion-safe:group-hover:scale-105" />
            <span className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/25 to-transparent" />
            <span className="absolute inset-x-3 bottom-3 flex flex-col">
              <span className="font-bold leading-tight">{languageName(code, locale)}</span>
              <span className="text-xs text-white/90 tabular-nums">{numberFormat.format(counts[code] ?? 0)} {t('label.videos')}</span>
            </span>
          </Link>
        ))}
      </div>
      {expanded && (
        <div id="landing-language-directory" onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); closeDirectory(); } }} className="rounded-xl border border-border p-3 sm:p-5">
          <div className="mb-5 flex min-h-11 items-center gap-2 rounded-lg border border-border bg-background px-3">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <input ref={searchInput} type="search" value={query} onChange={(event) => setQuery(event.target.value)}
              placeholder={t('action.search')} aria-label={t('label.languages') + ': ' + t('action.search')} className="min-w-0 flex-1 bg-transparent py-2 outline-none" />
            <button type="button" className="grid min-h-11 min-w-11 place-items-center rounded focus-visible:ring-ring" onClick={() => { if (query) { setQuery(''); searchInput.current?.focus(); } else closeDirectory(); }}
              aria-label={t(query ? 'msg.clear_search' : 'action.close')}><X className="h-4 w-4" aria-hidden="true" /></button>
          </div>
          {directory}
          <button type="button" className="mt-4 min-h-11 text-sm font-medium text-brand-700 dark:text-brand-300" onClick={closeDirectory}>{t('action.close')}</button>
        </div>
      )}
    </div>
  );
}
