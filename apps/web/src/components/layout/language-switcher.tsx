'use client';

import { useState, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { useLanguage } from '@/providers/language-provider';
import { useT } from '@/hooks/use-t';
import { languageName, pickRedirectTarget } from '@/lib/language-data';
import { readStoredLevel, readStoredLevels } from '@/hooks/use-progress';
import { ChevronDown } from 'lucide-react';
import { LanguagePicker } from '@/components/language-picker';
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogTitle,
} from '@/components/ui/dialog';

export function LanguageSwitcher() {
  const t = useT();
  const { l1, l2, setLanguagePair } = useLanguage();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [storedLevels, setStoredLevels] = useState<Record<string, number>>({});
  useEffect(() => {
    if (!open) return;
    const refresh = () => setStoredLevels(readStoredLevels());
    refresh();
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, [open]);

  function handleConfirm(newL1: string, newL2: string) {
    // Content pages fall back to the dashboard; a universal page (Explore,
    // Saved Words, …) keeps the learner on that page for the new pair
    // (SPEC-146 § Entry points 3 and 7).
    const target = pickRedirectTarget(pathname) ?? 'dashboard';
    // An L2 with no level gets asked once, on the way in: the level drives the
    // video filter, hard-word highlighting and review ordering, so switching
    // into a language without one would silently fall back to defaults.
    const needsLevel = readStoredLevel(newL2) === undefined;
    setLanguagePair(newL1, newL2, needsLevel ? 'level-setup' : target);
    setOpen(false);
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {/* L2-only trigger button */}
      <DialogTrigger className="group flex h-9 min-w-0 max-w-[11rem] items-center gap-1 rounded-xl bg-muted px-2 text-xs font-semibold text-foreground hover:bg-highlight/60 hover:text-highlight-foreground focus-visible:outline-highlight-foreground motion-safe:transition-colors sm:px-3 sm:text-sm">
        <span className="truncate">{languageName(l2.code, l1.code)}</span>
        <ChevronDown aria-hidden className="size-3.5 shrink-0 motion-safe:transition-transform group-data-[state=open]:rotate-180" />
      </DialogTrigger>

      {/* Modal content — dialog variant uses tab-based narrow layout (ADR-0017) */}
      <DialogContent
        className="sm:max-w-md max-h-[90vh] overflow-y-auto"
        showCloseButton={false}
      >
        <DialogTitle className="sr-only">{t('title.select_language')}</DialogTitle>
        <LanguagePicker
          initialL1={l1.code}
          initialL2={l2.code}
          onConfirm={handleConfirm}
          variant="dialog"
          storedLevels={storedLevels}
        />
      </DialogContent>
    </Dialog>
  );
}
