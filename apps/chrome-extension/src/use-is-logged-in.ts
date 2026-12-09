/**
 * Whether the extension has a stored auth session, kept in sync with storage.
 *
 * The dictionary modal renders inside SavedWordsProvider (which exposes
 * `isLoggedIn`), but the line-explanation modal in page-dictionary-frame does
 * not — it still needs to pick the auth-aware Pro banner variant (SPEC-134:
 * "log in" prompt when signed out, "Upgrade" link when signed in).
 */

import { useEffect, useState } from 'react';
import { getAuthState } from './auth';

export function useIsLoggedIn(): boolean {
  const [isLoggedIn, setIsLoggedIn] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      getAuthState()
        .then((auth) => {
          if (!cancelled) setIsLoggedIn(!!auth?.token);
        })
        .catch(() => {});
    };
    refresh();
    const onChange = (
      changes: { [key: string]: chrome.storage.StorageChange },
      area: string,
    ) => {
      if (area === 'local' && changes.lpv_auth) refresh();
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => {
      cancelled = true;
      chrome.storage.onChanged.removeListener(onChange);
    };
  }, []);

  return isLoggedIn;
}
