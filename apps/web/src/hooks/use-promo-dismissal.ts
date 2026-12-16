'use client';

import { useCallback } from 'react';
import {
  isPromoDismissed,
  withPromoDismissed,
  type PromoScope,
} from '@langplayer/shared';
import { useSettingsContext } from '@/providers/settings-provider';
import { log } from '@/lib/logger';

/**
 * Read and write one promo's dismissal in the synced settings blob
 * (SPEC-133 §9.5). The map is keyed `<scope>:<promoId>`; `browser` is shared by
 * the web app and the extension, so a dismissal here is honoured there too.
 */
export function usePromoDismissal(promo: { id: string; scope: PromoScope }) {
  const { promoDismissals, updatePromoDismissals, loaded } = useSettingsContext();
  const dismissed = isPromoDismissed(promoDismissals, promo);

  const dismiss = useCallback(() => {
    log('[LP Web] promo: dismiss', { promo: promo.id, scope: promo.scope });
    updatePromoDismissals(withPromoDismissed(promoDismissals, promo));
  }, [promo, promoDismissals, updatePromoDismissals]);

  return { dismissed, dismiss, ready: loaded };
}
