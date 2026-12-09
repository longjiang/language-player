'use client';

import Link from 'next/link';
import { useT } from '@/hooks/use-t';
import { V2_ORIGIN } from '@/lib/classic-route-redirect';

/**
 * The landing page's one-line pointer at the Classic (v2) app.
 *
 * Deliberately quiet: no card, no border, no button — a single small muted
 * paragraph whose "here" is the only link. Language Player 3 is the product;
 * Classic exists for the features v3 has not ported yet (SPEC-071), so the
 * notice should be findable but not compete with the landing content.
 */
export function ClassicNotice() {
  const t = useT();

  return (
    <p className="mx-auto mt-10 max-w-2xl text-center text-xs leading-relaxed text-muted-foreground">
      {t.rich('landing.classic_notice', {
        link: (chunks) => (
          <a
            href={V2_ORIGIN}
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-2 transition-colors hover:text-foreground"
          >
            {chunks}
          </a>
        ),
      })}
    </p>
  );
}
