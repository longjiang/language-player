'use client';

import { settingsHelp } from '@langplayer/shared';
import { ContextHelp } from '@/components/docs/context-help';
import { useState, useEffect } from 'react';
import { Dialog, DialogClose, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useT } from '@/hooks/use-t';
import { settingsLogger } from '@/lib/logger';
import { ArrowLeft, X } from 'lucide-react';
import { SettingsList } from '@/components/settings/settings-list';
import { SettingsDetail } from '@/components/settings/settings-detail';
import { SETTINGS_TITLE_KEYS, type SettingsCategory } from '@/components/settings/settings-categories';

/** Matches Tailwind `md` — the app's small/large boundary (SPEC-052). */
const MD_BREAKPOINT = 768;

/**
 * Settings as a modal (ADR-0042).
 *
 * - narrow (< 768): small centered dialog, like the popup dictionary — the
 *   list first, then the category's detail with a back control.
 * - wide (>= 768): large modal, like the subs-search playback modal — category
 *   list + search as a left sidebar, detail on the right.
 *
 * Opening is always in place (no navigation); the `/[l1]/[l2]/settings/*`
 * routes render this same dialog so deep links open it on that category.
 */
export function SettingsDialog({
  open,
  onOpenChange,
  initialCategory = null,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialCategory?: SettingsCategory | null;
}) {
  const t = useT();
  const [isMd, setIsMd] = useState<boolean | null>(null);
  const [category, setCategory] = useState<SettingsCategory | null>(initialCategory);

  // Client-only width probe: the first render matches SSR (null → nothing), so
  // there is no hydration mismatch when a deep-linked route opens the dialog.
  useEffect(() => {
    const mql = window.matchMedia(`(min-width: ${MD_BREAKPOINT}px)`);
    const check = () => setIsMd(mql.matches);
    check();
    mql.addEventListener('change', check);
    return () => mql.removeEventListener('change', check);
  }, []);

  // Every open starts from a known pane: the deep-linked category, else
  // Display on wide (sidebar visible) or the list on narrow.
  useEffect(() => {
    if (!open || isMd === null) return;
    setCategory(initialCategory ?? (isMd ? 'display' : null));
    settingsLogger.log(`settings dialog opened category=${initialCategory ?? (isMd ? 'display' : 'list')} wide=${isMd}`);
  }, [open, initialCategory, isMd]);

  if (isMd === null) return null;

  const selectCategory = (key: SettingsCategory) => {
    setCategory(key);
    settingsLogger.log(`settings dialog category=${key}`);
  };

  if (isMd) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          showCloseButton={false}
          className="flex h-[85vh] flex-col gap-0 overflow-hidden p-0 md:max-w-5xl"
        >
          <DialogTitle className="sr-only">{t('title.settings')}</DialogTitle>
          <div className="grid min-h-0 flex-1 grid-cols-[280px_1fr]">
            <aside className="flex min-h-0 flex-col border-e border-border bg-background">
              <SettingsList selectedKey={category} onSelect={selectCategory} />
            </aside>
            <div className="flex min-h-0 min-w-0 flex-col">
              <SettingsPaneHeader category={category} />
              <div key={category} className="min-h-0 flex-1 overflow-y-auto motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-150 motion-safe:ease-out" data-settings-scroll>
                <SettingsDetail category={category} />
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="flex max-h-[85vh] flex-col gap-0 overflow-hidden p-0 w-[28rem] max-w-[90vw] sm:max-w-[28rem]"
      >
        <DialogTitle className="sr-only">{t('title.settings')}</DialogTitle>
        <SettingsPaneHeader category={category} onBack={category ? () => setCategory(null) : undefined} />
        {category === null ? (
          <SettingsList selectedKey={null} onSelect={selectCategory} showTitle={false} />
        ) : (
          <div key={category} className="min-h-0 flex-1 overflow-y-auto motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-150 motion-safe:ease-out" data-settings-scroll>
            <SettingsDetail category={category} />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** The header and scrollbar are siblings, so content never passes under Close. */
function SettingsPaneHeader({ category, onBack }: { category: SettingsCategory | null; onBack?: () => void }) {
  const t = useT();
  return (
    <header className="flex shrink-0 items-center gap-2 border-b border-border bg-card px-4 py-2.5" data-settings-header>
      {onBack && (
        <Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0"
          aria-label={t('action.back')} onClick={onBack}>
          <ArrowLeft aria-hidden className="h-4 w-4 rtl:rotate-180" />
        </Button>
      )}
      <h2 className="min-w-0 flex-1 truncate px-1 text-xl font-semibold">
        {category === 'agents' ? 'Agents' : t(category ? SETTINGS_TITLE_KEYS[category] : 'title.settings')}
      </h2>
      <ContextHelp article={settingsHelp(category)} />
      <DialogClose asChild>
        <Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0" aria-label={t('action.close')}>
          <X className="h-4 w-4" />
        </Button>
      </DialogClose>
    </header>
  );
}
