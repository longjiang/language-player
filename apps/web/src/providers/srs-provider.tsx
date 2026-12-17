'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { useSrsStore } from '@/hooks/use-srs';

type SrsContextValue = ReturnType<typeof useSrsStore>;

const SrsContext = createContext<SrsContextValue | undefined>(undefined);

/**
 * One SRS store per app shell (ADR-0064): the header, review page,
 * saved-words page and dictionary cards share the same hydrated deck, so a
 * rating updates the header dots immediately and only one GET /srs is made
 * (ADR-0040).
 */
export function SrsProvider({ children }: { children: ReactNode }) {
  const value = useSrsStore();
  return <SrsContext.Provider value={value}>{children}</SrsContext.Provider>;
}

export function useSrs(): SrsContextValue {
  const value = useContext(SrsContext);
  if (!value) throw new Error('useSrs must be used within <SrsProvider>');
  return value;
}
