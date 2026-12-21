import { useEffect, useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createPopupTranslationPreference, POPUP_TRANSLATION_KEY } from '@langplayer/utils';

let writes = Promise.resolve();
const preference = createPopupTranslationPreference(
  () => AsyncStorage.getItem(POPUP_TRANSLATION_KEY),
  value => {
    // Keep the latest choice durable even when the user flips the switch quickly.
    writes = writes.catch(() => {}).then(() => AsyncStorage.setItem(POPUP_TRANSLATION_KEY, value));
    return writes;
  },
);

export function usePopupTranslationPreference() {
  const shown = useSyncExternalStore(preference.subscribe, preference.getSnapshot);
  useEffect(() => { void preference.load(); }, []);
  return [shown, preference.set] as const;
}
