'use client';

import { AppHeader } from '@/components/admin/app-header';
import { NAV_GROUPS, isActiveHref } from '@/components/layout/nav-items';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogOverlay, DialogPortal, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { useT } from '@/hooks/use-t';
import { cn } from '@/lib/utils';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Menu, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

// Match the responsive CSS classes below. A 13-inch iPad is 1024 CSS px
// wide in portrait; 1024px landscape remains sufficient for the sidebar.
const WIDE_LAYOUT = '(min-width: 1100px), (min-width: 1024px) and (orientation: landscape)';

export function AdminShell({ children }: { children: React.ReactNode }) {
  const t = useT();
  const pathname = usePathname() ?? '';
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const media = window.matchMedia?.(WIDE_LAYOUT);
    if (!media) return;
    const closeWhenWide = () => { if (media.matches) setMenuOpen(false); };
    media.addEventListener('change', closeWhenWide);
    return () => media.removeEventListener('change', closeWhenWide);
  }, []);

  function navGroups(compact = false) {
    return NAV_GROUPS.map(group => (
      <div key={group.labelKey}>
        <p className="px-3 pb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {t(group.labelKey)}
        </p>
        <div className="space-y-0.5">
          {group.items.map(item => {
            const Icon = item.icon;
            const active = isActiveHref(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  'flex items-center gap-2.5 whitespace-nowrap rounded-lg px-3 py-2 text-sm transition-colors',
                  compact && 'min-h-11',
                  active ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:bg-accent/50 hover:text-foreground',
                )}
                aria-current={active ? 'page' : undefined}
                onClick={compact ? () => setMenuOpen(false) : undefined}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {t(item.labelKey)}
              </Link>
            );
          })}
        </div>
      </div>
    ));
  }

  return (
    <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
      <div className="min-h-screen">
        <AppHeader navigation={
          <DialogTrigger asChild>
            <Button variant="ghost" size="icon" className="h-11 w-11 shrink-0 lg:landscape:hidden min-[1100px]:hidden" aria-label={t('a11y.menu')}>
              <Menu className="h-5 w-5" aria-hidden="true" />
            </Button>
          </DialogTrigger>
        } />

        <DialogPortal>
          <DialogOverlay />
          <DialogPrimitive.Content
            aria-describedby={undefined}
            className="fixed inset-y-0 left-0 z-50 flex w-[min(18rem,85vw)] flex-col border-r border-border bg-background text-foreground shadow-xl outline-none data-[state=open]:animate-in data-[state=open]:slide-in-from-left data-[state=closed]:animate-out data-[state=closed]:slide-out-to-left"
          >
            <div className="flex shrink-0 items-center justify-between border-b border-border px-4 py-2">
              <DialogTitle>{t('title.admin_console')}</DialogTitle>
              <DialogClose asChild>
                <Button variant="ghost" size="icon" className="h-11 w-11" aria-label={t('action.close')}>
                  <X className="h-5 w-5" aria-hidden="true" />
                </Button>
              </DialogClose>
            </div>
            <nav aria-label={t('a11y.menu')} className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain p-4">
              {navGroups(true)}
            </nav>
          </DialogPrimitive.Content>
        </DialogPortal>

        <div className="mx-auto flex max-w-7xl gap-6 px-4 py-8">
          <aside className="hidden w-56 shrink-0 lg:landscape:block min-[1100px]:block">
            <nav aria-label={t('a11y.menu')} className="sticky top-20 space-y-5">
              {navGroups()}
            </nav>
          </aside>
          <main className="min-w-0 flex-1">{children}</main>
        </div>
      </div>
    </Dialog>
  );
}
