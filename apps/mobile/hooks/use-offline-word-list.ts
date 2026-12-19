/**
 * Offline availability of the Study → Word List (SPEC-137 Phases 4–5).
 *
 * The list is a server index; the band sidecar carries the same index on
 * device. This hook answers what the screen should show when the app is
 * offline: the list works, its offline data needs an update, or the language
 * has no offline list at all.
 */

import { useEffect, useState } from 'react';
import {
  baseLanguageCode,
  isHskWordListL2,
  supportsWordList,
} from '@langplayer/shared';
import { useEffectiveOffline } from '@/contexts/SyncStatusContext';
import { useDictionaryContext } from '@/contexts/DictionaryContext';
import { getBandSidecarMeta } from '@/lib/band-sidecar';

export type OfflineWordListState =
  | 'online'
  | 'working'
  | 'needs-update'
  | 'requires-connection';

export function useOfflineWordListState(l2: string): OfflineWordListState {
  const effectiveOffline = useEffectiveOffline();
  const { downloadStatesVersion } = useDictionaryContext();
  const [state, setState] = useState<OfflineWordListState>('online');

  useEffect(() => {
    if (!effectiveOffline) {
      setState('online');
      return;
    }
    const code = baseLanguageCode(l2);
    if (!supportsWordList(code)) {
      setState('requires-connection');
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const meta = await getBandSidecarMeta(code);
        if (cancelled) return;
        if (!meta) {
          setState('needs-update');
          return;
        }
        const hasData = isHskWordListL2(code) ? meta.hasHsk : meta.hasBands;
        setState(hasData ? 'working' : 'requires-connection');
      } catch {
        if (!cancelled) setState('needs-update');
      }
    })();
    return () => {
      cancelled = true;
    };
    // downloadStatesVersion re-checks after a sidecar install (SPEC-137).
  }, [l2, effectiveOffline, downloadStatesVersion]);

  return state;
}
