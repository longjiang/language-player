import { useMemo } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { translationFetcher, type TranslationSurface } from '@/lib/translation-fetch';

/** Token refresh must not reset the current page; identity changes must. */
export function useTranslationAccess(surface: TranslationSurface = 'unknown') {
  const { user, token, loading } = useAuth();
  const ownerId = !loading && token && user ? user.id : null;
  const fetcher = useMemo(() => translationFetcher(ownerId,surface), [ownerId,surface]);
  return { ownerId, fetcher };
}
