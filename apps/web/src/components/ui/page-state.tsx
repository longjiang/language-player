import type { ReactNode } from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';
import { useT } from '@/hooks/use-t';

export function PageLoading() {
  const t = useT();
  return (
    <div role="status" className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
      <Loader2 aria-hidden className="size-5 motion-safe:animate-spin" />
      {t('msg.loading')}
    </div>
  );
}

export function PageError({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="flex items-center gap-3 rounded-xl border border-destructive/40 bg-card p-4 text-sm text-card-foreground [overflow-wrap:anywhere]">
      <AlertCircle aria-hidden className="size-5 shrink-0 text-destructive" />
      {children}
    </div>
  );
}
