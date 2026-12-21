'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { createPopupTranslationPreference, POPUP_TRANSLATION_KEY } from '@langplayer/utils';

const preference = createPopupTranslationPreference(
  () => window.localStorage.getItem(POPUP_TRANSLATION_KEY),
  value => window.localStorage.setItem(POPUP_TRANSLATION_KEY, value),
);
const serverSnapshot = () => false;

export function usePopupTranslationPreference() {
  const shown = useSyncExternalStore(preference.subscribe, preference.getSnapshot, serverSnapshot);
  useEffect(() => { void preference.load(); }, []);
  return [shown, preference.set] as const;
}
