'use client';

import { useEffect, useMemo, useState } from 'react';
import { createReaderOverlayTimer } from '@langplayer/shared';

export function useReaderOverlay(scope: string | undefined) {
  const token = useMemo(() => ({ scope }), [scope]);
  const [revealedToken, setRevealedToken] = useState<typeof token>();
  const timer = useMemo(() => createReaderOverlayTimer(visible => {
    setRevealedToken(visible ? token : undefined);
  }), [token]);
  useEffect(() => timer.cancel, [timer]);
  return { shown: scope === undefined || revealedToken === token, reveal: timer.reveal };
}
