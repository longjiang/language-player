'use client';

import { useSyncExternalStore } from 'react';

function subscribe(change: () => void): () => void {
  window.addEventListener('online', change);
  window.addEventListener('offline', change);
  return () => {
    window.removeEventListener('online', change);
    window.removeEventListener('offline', change);
  };
}

const browserOnline = () => navigator.onLine !== false;
const serverOnline = () => true;

export function useNetworkOnline(): boolean {
  return useSyncExternalStore(subscribe, browserOnline, serverOnline);
}
