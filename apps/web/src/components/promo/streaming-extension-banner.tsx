'use client';

import { Plus } from 'lucide-react';
import { PLATFORM_LINKS, PROMO_IDS } from '@langplayer/shared';
import { PromoBanner } from './promo-banner';

/**
 * Explore's streaming-site banner (SPEC-133 A6).
 *
 * A 2×2 cluster of service marks, vertically centred against the sentence, and
 * a dismiss ×. The linked phrase inside the sentence is the only call to action
 * — the standalone "Get the extension" button was removed.
 *
 * Brand marks live in `apps/web/public/img/platforms/` as committed SVGs — never
 * loaded from a third-party host at runtime (ADR-0046). They are the trademarks
 * of their owners, used only to indicate where the extension works; the Netflix
 * "N" comes from Simple Icons, Prime Video's 2024 wordmark and the Disney+ logo
 * from Wikimedia Commons (both PD-textlogo). Each mark sits on its brand's tile
 * colour, app-icon style, with white variants for the two wordmarks so they stay
 * legible.
 *
 * Dismissal is `webStreamingExtension` (`browser` scope), the same id the
 * earlier card used, so nobody who dismissed it sees this one.
 */

/** App-icon style tiles: the brand's own mark on the brand's tile colour.
 *  The colours below are literal brand colours, not theme tokens — AGENTS'
 *  design-token rule governs UI chrome, and a brand mark is content. */
const TILE_BG: Record<string, string> = {
  netflix: '#000000',
  prime: '#1399E3',
  disney: '#07134A',
};

const MARKS = [
  { key: 'netflix', src: '/img/platforms/netflix.svg', label: 'Netflix', width: 'w-[10px]' },
  {
    key: 'prime',
    src: '/img/platforms/prime-video-white.svg',
    label: 'Prime Video',
    width: 'w-4',
  },
  {
    key: 'disney',
    src: '/img/platforms/disney-plus-white.svg',
    label: 'Disney+',
    width: 'w-4',
  },
] as const;

function ServiceTiles() {
  return (
    <span className="grid shrink-0 grid-cols-2 gap-0.5" aria-hidden="true">
      {MARKS.map((mark) => (
        <span
          key={mark.key}
          className="flex h-[18px] w-[18px] items-center justify-center rounded"
          style={{ backgroundColor: TILE_BG[mark.key] }}
        >
          {/* Public SVG asset: a plain <img> keeps the mark crisp at this size
              and avoids the optimizer's raster round-trip. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={mark.src} alt="" className={`${mark.width} h-auto object-contain`} />
        </span>
      ))}
      <span className="flex h-[18px] w-[18px] items-center justify-center rounded bg-muted">
        <Plus className="h-2.5 w-2.5 text-muted-foreground" />
      </span>
    </span>
  );
}

export function StreamingExtensionBanner() {
  return (
    <PromoBanner
      promo={PROMO_IDS.webStreamingExtension}
      messageKey="promo.streaming_shows"
      linkHref={PLATFORM_LINKS.chrome}
      leading={<ServiceTiles />}
    />
  );
}
