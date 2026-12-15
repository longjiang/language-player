'use client';

import { Check, X } from 'lucide-react';
import { useT } from '@/hooks/use-t';
import {
  VISUAL_STATE_PAIRS,
  VISUAL_STATES,
  pairUsesRawColor,
  resolveVisualPair,
  rgbToCss,
  type VisualStatePair,
  type VisualTheme,
} from '@langplayer/shared';
import { VISUAL_STATE_LABEL_KEYS } from './state-label-keys';

function classHint(pair: VisualStatePair): string {
  return [pair.foreground.asClass, pair.background.asClass]
    .filter(Boolean)
    .join(' · ');
}

/**
 * Color section: every required web state pair with its current rendered
 * colors, computed WCAG ratio, and pass/fail result. Raw-color pairs are
 * tagged so the Task 4 migration list stays visible while reviewing.
 */
export function ColorSection({ theme }: { theme: VisualTheme }) {
  const t = useT();
  const webPairs = VISUAL_STATE_PAIRS.filter((pair) => pair.platform === 'web');

  return (
    <section aria-labelledby="design-color">
      <h2 id="design-color" className="text-xl font-semibold">
        {t('label.color')}
      </h2>
      <p className="mt-1 text-xs text-muted-foreground">
        {t('label.contrast_ratio')} · WCAG 2.1 AA (4.5:1 / 3:1)
      </p>
      <div className="mt-4 space-y-6">
        {VISUAL_STATES.map((state) => {
          const pairs = webPairs.filter((pair) => pair.state === state.id);
          if (pairs.length === 0) return null;

          return (
            <div key={state.id}>
              <h3 className="text-base font-semibold">
                {t(VISUAL_STATE_LABEL_KEYS[state.id])}
              </h3>
              <ul className="mt-2 space-y-1">
                {pairs.map((pair) => {
                  const resolved = resolveVisualPair(pair, theme);
                  const raw = pairUsesRawColor(pair);
                  return (
                    <li
                      key={pair.id}
                      className="flex flex-wrap items-center gap-2 rounded-md border border-border px-3 py-2 text-sm"
                      title={pair.sources.join('\n')}
                    >
                      <span
                        aria-hidden
                        className="inline-flex h-8 min-w-16 items-center justify-center rounded px-2 font-mono text-xs"
                        style={{
                          backgroundColor: rgbToCss(resolved.background),
                          color: rgbToCss(resolved.foreground),
                        }}
                      >
                        Aa
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-xs text-muted-foreground">
                          {pair.label}
                        </span>
                        <code className="block truncate text-xs">
                          {classHint(pair)}
                        </code>
                      </span>
                      <span className="text-right">
                        <span className="block font-mono text-xs">
                          {resolved.ratio.toFixed(2)}:1
                        </span>
                        <span className="block text-[10px] text-muted-foreground">
                          ≥ {resolved.required}:1
                        </span>
                      </span>
                      <span
                        role="img"
                        aria-label={
                          resolved.passes ? t('label.passed') : t('label.failed')
                        }
                        className={
                          resolved.passes
                            ? 'text-foreground'
                            : 'text-destructive'
                        }
                      >
                        {resolved.passes ? (
                          <Check className="h-4 w-4" aria-hidden />
                        ) : (
                          <X className="h-4 w-4" aria-hidden />
                        )}
                      </span>
                      {raw && (
                        <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                          {t('label.raw_color')}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </div>
    </section>
  );
}
