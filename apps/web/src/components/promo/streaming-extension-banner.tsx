'use client';

import { Chrome, ExternalLink, X } from 'lucide-react';
import { useT } from '@/hooks/use-t';
import { usePromoDismissal } from '@/hooks/use-promo-dismissal';
import { PLATFORM_LINKS, PROMO_IDS } from '@langplayer/shared';

/**
 * Explore's streaming-site banner (SPEC-133 A6).
 *
 * Layout is the owner's mockup: a 2×2 cluster of service marks, the sentence
 * with an inline link, a "Get the extension" button, and a dismiss ×. It is the
 * same dismissal as before (`webStreamingExtension`, `browser` scope), so anyone
 * who already dismissed the earlier card will not see this one.
 *
 * **The tiles are typographic placeholders.** The repository ships no service
 * logos and the app may not load third-party hosts (ADR-0046), so each tile is a
 * monogram drawn with design tokens. Drop official marks into
 * `apps/web/public/img/platforms/` and replace the `SERVICE_TILES` render when
 * the assets and their usage terms are settled — nothing else needs to change.
 */

const SERVICE_TILES = [
  { key: 'netflix', label: 'N', title: 'Netflix' },
  { key: 'prime', label: 'prime', title: 'Prime Video' },
  { key: 'disney', label: 'D+', title: 'Disney+' },
  { key: 'more', label: '+', title: '' },
] as const;

function ServiceTiles() {
  return (
    <span className="grid shrink-0 grid-cols-2 gap-1" aria-hidden="true">
      {SERVICE_TILES.map((tile) => (
        <span
          key={tile.key}
          className="flex h-5 w-5 items-center justify-center rounded bg-muted text-[8px] font-bold leading-none text-muted-foreground"
        >
          {tile.label}
        </span>
      ))}
    </span>
  );
}

export function StreamingExtensionBanner() {
  const t = useT();
  const { dismissed, dismiss, ready } = usePromoDismissal(PROMO_IDS.webStreamingExtension);
  if (!ready || dismissed) return null;

  const linkClass = 'font-medium text-primary hover:underline';
  const external = 'noopener noreferrer';

  return (
    <aside className="relative mb-6 flex items-start gap-3 rounded-xl border border-border bg-card px-4 py-3 pr-10">
      <ServiceTiles />

      {/* Message on the first line, the button on its own line beneath it. */}
      <div className="min-w-0 flex-1">
        <p className="text-sm text-muted-foreground">
          {t.rich('promo.streaming_shows', {
            ext: (chunks) => (
              <a
                href={PLATFORM_LINKS.chrome}
                target="_blank"
                rel={external}
                className={linkClass}
              >
                {chunks}
              </a>
            ),
          })}
        </p>

        <a
          href={PLATFORM_LINKS.chrome}
          target="_blank"
          rel={external}
          className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-sm font-medium text-foreground transition-colors hover:bg-muted"
        >
          <Chrome className="h-4 w-4" />
          {t('promo.get_extension')}
          <ExternalLink className="h-3.5 w-3.5 text-muted-foreground" />
        </a>
      </div>

      <button
        type="button"
        onClick={dismiss}
        aria-label={t('promo.dont_show_again')}
        title={t('promo.dont_show_again')}
        className="absolute right-2 top-2 rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <X className="h-4 w-4" />
      </button>
    </aside>
  );
}
