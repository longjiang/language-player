/**
 * Rare-Han glyph rendering for the extension (SPEC-135 EXT-35 / SPEC-104).
 *
 * Codepoints outside the system CJK fonts (e.g. U+26030 𦀰) render as a blank
 * gap on most devices. The web app fetches an on-demand subset from the
 * Flask `/glyph-font` service and renders a chip until it arrives; the
 * extension does the same here, through its background relay (binary base64).
 *
 * Presentation only: the original text is always what gets copied, saved,
 * looked up and tokenized.
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  collectRareCodePoints,
  splitRareGlyphRuns,
  rareFontFamily,
  rareGlyphParam,
  type RareGlyphStyle,
} from '@langplayer/shared';
import { API_BASE } from './api-config';
import { apiFetch, apiFetchBinary } from './api-fetch';
import { log, logwarn } from './i18n';

interface LoadedFamily {
  hash: string;
  family: string;
  covered: Set<number>;
}

const loadedFamilies: LoadedFamily[] = [];
const inflight = new Map<string, Promise<LoadedFamily | null>>();

function findFamily(cps: number[]): LoadedFamily | null {
  if (cps.length === 0) return null;
  for (const family of loadedFamilies) {
    if (cps.every((cp) => family.covered.has(cp))) return family;
  }
  return null;
}

async function loadFamily(cps: number[], style: RareGlyphStyle): Promise<LoadedFamily | null> {
  const key = `${style}:${rareGlyphParam(cps)}`;
  const existing = inflight.get(key);
  if (existing) return existing;

  const promise = (async () => {
    try {
      const res = await apiFetch(
        `${API_BASE}/glyph-font/manifest?style=${style}&cps=${encodeURIComponent(rareGlyphParam(cps))}`,
      );
      if (!res.ok) throw new Error(`manifest HTTP ${res.status}`);
      const manifest = await res.json() as {
        hash?: string | null;
        covered?: string[];
        fonts?: Record<string, { url?: string }>;
      };
      if (!manifest.hash || !manifest.fonts) return null;

      const format = manifest.fonts.woff2 ? 'woff2' : manifest.fonts.ttf ? 'ttf' : Object.keys(manifest.fonts)[0];
      const url = format ? manifest.fonts[format]?.url : undefined;
      if (!url) return null;

      const absolute = url.startsWith('http')
        ? url
        : `${API_BASE.replace(/\/+$/, '')}${url.startsWith('/') ? '' : '/'}${url}`;
      const binary = await apiFetchBinary(absolute);
      if (!binary.ok || !binary.bytes) throw new Error(`subset HTTP ${binary.status}`);

      const family = rareFontFamily(manifest.hash);
      const face = new FontFace(family, binary.bytes.buffer as ArrayBuffer, { display: 'swap' });
      await face.load();
      document.fonts.add(face);

      const covered = new Set<number>((manifest.covered ?? []).map((hex) => parseInt(hex, 16)));
      const loaded: LoadedFamily = { hash: manifest.hash, family, covered };
      loadedFamilies.push(loaded);
      log('[LP Extension] rare-glyph subset loaded', {
        hash: manifest.hash,
        format,
        covered: covered.size,
        bytes: binary.bytes.byteLength,
      });
      return loaded;
    } catch (err) {
      logwarn('[LP Extension] rare-glyph subset failed; keeping the chip', err);
      return null;
    } finally {
      inflight.delete(key);
    }
  })();

  inflight.set(key, promise);
  return promise;
}

/** Resolve the subset family covering every rare codepoint in `text`. */
export function useRareGlyphFamily(text: string, style: RareGlyphStyle = 'sans'): {
  family: string | null;
  covered: Set<number>;
  pending: boolean;
} {
  const cps = useMemo(() => collectRareCodePoints(text), [text]);
  const cpsKey = cps.join(',');
  const [state, setState] = useState<{ family: string | null; covered: Set<number> }>(() => {
    const known = findFamily(cps);
    return { family: known?.family ?? null, covered: known?.covered ?? new Set() };
  });

  useEffect(() => {
    if (cps.length === 0) {
      setState({ family: null, covered: new Set() });
      return;
    }
    const known = findFamily(cps);
    if (known) {
      setState({ family: known.family, covered: known.covered });
      return;
    }
    let cancelled = false;
    void loadFamily(cps, style).then((family) => {
      if (cancelled) return;
      setState({ family: family?.family ?? null, covered: family?.covered ?? new Set() });
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cpsKey, style]);

  return { ...state, pending: cps.length > 0 && !state.family };
}

/**
 * Render L2 text, replacing rare codepoints with the subset glyph once it has
 * loaded and with an accessible `?` chip until then. Ordinary text is returned
 * untouched, so this is safe to wrap around every word.
 */
export const RareGlyphText: React.FC<{
  text: string;
  style?: RareGlyphStyle;
  className?: string;
}> = ({ text, style = 'sans', className }) => {
  const { family, covered } = useRareGlyphFamily(text, style);
  const runs = useMemo(() => splitRareGlyphRuns(text), [text]);
  const hasRare = runs.some((run) => run.kind === 'rare');
  if (!hasRare) return <>{text}</>;

  return (
    <span className={className}>
      {runs.map((run, index) => {
        if (run.kind !== 'rare') return <React.Fragment key={index}>{run.text}</React.Fragment>;
        if (family && covered.has(run.codePoint)) {
          return <span key={index} style={{ fontFamily: family }}>{run.text}</span>;
        }
        return (
          <span
            key={index}
            className="lpv-rare-glyph"
            data-rare-glyph={run.label}
            title={run.label}
            aria-label={run.label}
          >?</span>
        );
      })}
    </span>
  );
};
