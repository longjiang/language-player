import { useSyncExternalStore } from 'react';
import { productAnalytics } from '@/lib/product-analytics';

export function useProductAnalytics() {
  return useSyncExternalStore(productAnalytics.subscribe, productAnalytics.getSnapshot, productAnalytics.getSnapshot);
}
