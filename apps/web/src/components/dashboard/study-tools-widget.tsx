'use client';

import Link from 'next/link';
import { BookMarked, BookText, Gauge, GraduationCap, Grid2X2, Languages, Route, type LucideIcon } from 'lucide-react';
import { hasTextbookForL2 } from '@langplayer/textbooks';
import { navGroupsFor, webNavHref, type NavRouteId } from '@langplayer/shared';
import { useLanguage } from '@/providers/language-provider';
import { useT } from '@/hooks/use-t';
import { baseCode } from '@/lib/language-data';
import { DashboardWidgetShell } from './widget-shell';
import { DashboardLevelBadge } from './level-badge';
import type { DashboardWidgetProps } from './widget-types';

const SHORTCUT_ORDER: NavRouteId[] = ['dictionary', 'word-list', 'learning-path', 'level-test', 'apps', 'grammar'];
const SHORTCUT_ICONS: Partial<Record<NavRouteId, LucideIcon>> = {
  dictionary: BookMarked,
  'word-list': BookText,
  'learning-path': Route,
  'level-test': Gauge,
  apps: Grid2X2,
  grammar: Languages,
};

/**
 * Study Tools — direct shortcuts, gated by the shared navigation registry
 * (SPEC-146). It is an action widget, not a content widget: no header chevron,
 * no carousel and no empty/loading state.
 */
export function StudyToolsWidget({
  profileLevel,
}: DashboardWidgetProps) {
  const { l1, l2 } = useLanguage();
  const t = useT();
  const l2Code = baseCode(l2.code);
  const study = navGroupsFor({
    l2: l2Code,
    platform: 'web',
    hasTextbook: hasTextbookForL2(l2Code),
  }).find((group) => group.label === 'Study');

  const shortcuts = SHORTCUT_ORDER.flatMap((route) => {
    const link = study?.links.find((item) => item.route === route);
    if (!link) return [];
    return [{ ...link, icon: SHORTCUT_ICONS[route] ?? BookMarked }];
  });

  return (
    <DashboardWidgetShell
      id="study-tools"
      title={t('title.study_tools')}
      icon={GraduationCap}
      showChevron={false}
      badge={<DashboardLevelBadge level={profileLevel} l2Code={l2Code} />}
      badgeInline
      bodyClassName="px-1.5 pb-1.5"
    >
      <div className="grid min-h-0 flex-1 gap-1" style={{ gridTemplateColumns: `repeat(${shortcuts.length}, minmax(0, 1fr))` }}>
        {shortcuts.map((shortcut) => {
          const Icon = shortcut.icon;
          return (
            <Link
              key={shortcut.route}
              href={webNavHref(shortcut.href, l1.code, l2.code)}
              className="flex min-h-11 min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-1 py-1 text-center text-xs font-medium leading-snug text-muted-foreground motion-safe:transition-colors hover:bg-highlight/30 hover:text-highlight-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-highlight-foreground"
            >
              <Icon aria-hidden="true" className="h-6 w-6 shrink-0 text-highlight-foreground" />
              <span className="line-clamp-2 w-full break-words">{t(shortcut.key)}</span>
            </Link>
          );
        })}
      </div>
    </DashboardWidgetShell>
  );
}
