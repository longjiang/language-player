'use client';

import { BookOpen } from 'lucide-react';
import { useT } from '@/hooks/use-t';

export function DocPageHeading() {
  const t = useT();
  return (
    <div className="min-w-0 text-start">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10">
          <BookOpen className="h-5 w-5 text-primary" aria-hidden="true" />
        </div>
        <h1 className="min-w-0 text-2xl font-bold tracking-tight sm:text-3xl">{t('title.documentation')}</h1>
      </div>
      <p className="mt-3 text-sm text-muted-foreground">
        {t('docs.guides_reference')}
      </p>
    </div>
  );
}
