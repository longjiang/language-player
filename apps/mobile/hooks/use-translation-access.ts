import { useMemo } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { translationFetcher } from '@/lib/translation-fetch';

/** Token refresh must not reset the current page; identity changes must. */
export function useTranslationAccess() {
  const { user, token, loading } = useAuth();
  const ownerId = !loading && token && user ? user.id : null;
  const fetcher = useMemo(() => translationFetcher(ownerId), [ownerId]);
  return { ownerId, fetcher };
}
